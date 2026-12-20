import { handler, readBody } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { logActivity } from "@/lib/activity";

export const PATCH = handler(async (req, { id }) => {
  const { workspace, user } = await requireApi();
  const t = await prisma.task.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!t) throw new HttpError(404, "Task not found.");
  const b = await readBody(req);
  const data: { done?: boolean; dueAt?: Date; remindedAt?: null } = {};
  if ("done" in b) data.done = b.done === true;
  if ("dueAt" in b) {
    const d = new Date(String(b.dueAt));
    if (isNaN(d.getTime())) throw new HttpError(400, "Pick a due date.");
    data.dueAt = d;
    data.remindedAt = null; // rescheduled: remind again at the new time
  }
  const task = await prisma.task.update({ where: { id }, data });
  if (data.done === true && !t.done) {
    await logActivity(workspace.id, t.contactId, "task_done", t.title, { userId: user.id, name: user.name });
  }
  return task;
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi();
  const res = await prisma.task.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!res.count) throw new HttpError(404, "Task not found.");
  return { ok: true };
});
