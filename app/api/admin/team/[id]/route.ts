import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireSuperAdmin } from "@/lib/auth";
import { adminLog, sendPasswordLink } from "@/lib/admin";
import { rateLimit } from "@/lib/ratelimit";

// Resend an admin's set-password link.
export const POST = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user?.isSuperAdmin) throw new HttpError(404, "Admin not found.");
  if (str((await readBody(req)).action, 30) !== "resend") throw new HttpError(400, "Unknown action.");
  await rateLimit(`admin-invite:${id}`, 5, 3600);
  await sendPasswordLink(user, "admin_invite");
  await adminLog(s.user, { action: "admin.user_reset_link", targetType: "admin", targetId: id, targetLabel: user.email }, req);
  return { ok: true, message: `Link emailed to ${user.email}.` };
});

// Remove a platform admin. You can't remove yourself or the last admin.
export const DELETE = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  if (id === s.user.id) throw new HttpError(400, "You can't remove yourself. Ask another admin.");
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, isSuperAdmin: true, _count: { select: { memberships: true } } } });
  if (!user?.isSuperAdmin) throw new HttpError(404, "Admin not found.");
  if ((await prisma.user.count({ where: { isSuperAdmin: true } })) <= 1) throw new HttpError(400, "There must be at least one platform admin.");
  if (user._count.memberships) {
    await prisma.user.update({ where: { id }, data: { isSuperAdmin: false, sessionVersion: { increment: 1 } } });
  } else {
    await prisma.user.delete({ where: { id } });
  }
  await adminLog(s.user, { action: "admin.admin_removed", targetType: "admin", targetId: id, targetLabel: user.email }, req);
  return { ok: true };
});
