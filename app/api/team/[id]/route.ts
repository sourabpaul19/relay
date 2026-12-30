import { handler, readBody } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { audit } from "@/lib/audit";

async function load(id: string, workspaceId: string) {
  const m = await prisma.membership.findFirst({ where: { id, workspaceId }, include: { user: true } });
  if (!m) throw new HttpError(404, "Member not found.");
  return m;
}

// Change role
export const PATCH = handler(async (req, { id }) => {
  const { workspace, user, account } = await requireApi(["owner", "admin"]);
  const m = await load(id, workspace.id);
  if (m.role === "owner") throw new HttpError(400, "The owner's role can't be changed.");
  const role = (await readBody(req)).role === "admin" ? "admin" : "agent";
  await prisma.membership.update({ where: { id }, data: { role } });
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "member.role_changed", detail: `${m.user.email} → ${role}`, req });
  return { ok: true };
});

export const DELETE = handler(async (req, { id }) => {
  const { workspace, user, account } = await requireApi(["owner", "admin"]);
  const m = await load(id, workspace.id);
  if (m.role === "owner") throw new HttpError(400, "The owner can't be removed.");
  if (m.userId === user.id) throw new HttpError(400, "You can't remove yourself.");
  await prisma.membership.delete({ where: { id } });
  await prisma.contact.updateMany({ where: { workspaceId: workspace.id, assigneeId: m.userId }, data: { assigneeId: null } });
  await prisma.appointment.updateMany({ where: { workspaceId: workspace.id, staffId: m.userId, startsAt: { gt: new Date() } }, data: { staffId: null } });
  // Their open follow-ups go to the customer's new owner, or the workspace owner.
  await prisma.task.updateMany({ where: { workspaceId: workspace.id, assigneeId: m.userId, done: false }, data: { assigneeId: null } });
  await clearCache(workspace.id, "stats");
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "member.removed", detail: m.user.email, req });
  return { ok: true };
});
