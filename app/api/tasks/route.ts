import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { logActivity } from "@/lib/activity";

export const POST = handler(async (req) => {
  const { workspace, user } = await requireApi();
  const b = await readBody(req);
  const contact = await prisma.contact.findFirst({
    where: { id: str(b.contactId, 100), workspaceId: workspace.id },
  });
  if (!contact) throw new HttpError(404, "Contact not found.");
  const title = str(b.title, 200);
  const dueAt = new Date(str(b.dueAt, 40));
  if (!title) throw new HttpError(400, "What's the follow-up?");
  if (isNaN(dueAt.getTime())) throw new HttpError(400, "Pick a due date.");
  // Assign to the chosen team member, else the contact's owner, else whoever created it.
  let assigneeId = contact.assigneeId ?? user.id;
  if (b.assigneeId) {
    const m = await prisma.membership.findFirst({ where: { workspaceId: workspace.id, userId: str(b.assigneeId, 40) } });
    if (!m) throw new HttpError(400, "That person isn't on this workspace.");
    assigneeId = m.userId;
  }
  const task = await prisma.task.create({
    data: { workspaceId: workspace.id, contactId: contact.id, title, dueAt, assigneeId },
  });
  await logActivity(workspace.id, contact.id, "task_added", title, { userId: user.id, name: user.name });
  return task;
});
