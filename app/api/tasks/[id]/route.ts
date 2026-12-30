import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";

export const PATCH = handler(async (req, { id }) => {
  const { workspace, user } = await requireApi();
  const t = await prisma.task.findFirst({ where: { id, workspaceId: workspace.id }, include: { contact: { select: { name: true, phone: true } } } });
  if (!t) throw new HttpError(404, "Task not found.");
  const b = await readBody(req);
  const data: { done?: boolean; doneAt?: Date | null; title?: string; dueAt?: Date; remindedAt?: null; assigneeId?: string | null } = {};
  if ("done" in b && (b.done === true) !== t.done) {
    data.done = b.done === true;
    data.doneAt = data.done ? new Date() : null;
  }
  if ("title" in b) {
    data.title = str(b.title, 200);
    if (!data.title) throw new HttpError(400, "What's the follow-up?");
  }
  if ("assigneeId" in b) {
    const to = str(b.assigneeId, 40);
    if (to && to !== t.assigneeId) {
      const m = await prisma.membership.findFirst({ where: { workspaceId: workspace.id, userId: to } });
      if (!m) throw new HttpError(400, "That person isn't on this workspace.");
    }
    data.assigneeId = to || null;
  }
  if ("dueAt" in b) {
    const d = new Date(String(b.dueAt));
    if (isNaN(d.getTime())) throw new HttpError(400, "Pick a due date.");
    if (d.getTime() !== t.dueAt.getTime()) {
      data.dueAt = d;
      data.remindedAt = null; // rescheduled: remind again at the new time
    }
  }
  const task = await prisma.task.update({ where: { id }, data });
  if (data.done === true && !t.done) {
    await logActivity(workspace.id, t.contactId, "task_done", t.title, { userId: user.id, name: user.name });
  }
  if (data.assigneeId && data.assigneeId !== t.assigneeId && data.assigneeId !== user.id && !task.done) {
    await notify(
      workspace.id,
      data.assigneeId,
      "assigned",
      `${user.name} gave you a follow-up: ${task.title}`,
      t.contact.name || "+" + t.contact.phone,
      `/inbox?c=${t.contactId}`
    );
  }
  return task;
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi();
  const res = await prisma.task.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!res.count) throw new HttpError(404, "Task not found.");
  return { ok: true };
});
