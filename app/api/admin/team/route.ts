// Platform admin team: add another admin. They get an emailed link to choose a password.
import { randomBytes } from "node:crypto";
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { adminLog, sendPasswordLink } from "@/lib/admin";

export const POST = handler(async (req) => {
  const s = await requireSuperAdmin();
  const b = await readBody(req);
  const name = str(b.name, 100);
  const email = str(b.email, 200).toLowerCase();
  if (!name) throw new HttpError(400, "Enter their name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, isSuperAdmin: true, _count: { select: { memberships: true, ownedAccounts: true } } },
  });
  if (existing?.isSuperAdmin) throw new HttpError(409, "That person is already a platform admin.");
  if (existing && (existing._count.memberships || existing._count.ownedAccounts)) {
    throw new HttpError(400, "That email is a customer login. Platform admins need their own email address.");
  }
  // A random password nobody knows: the admin sets their own through the emailed link.
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { name, isSuperAdmin: true, passwordHash, sessionVersion: { increment: 1 } } })
    : await prisma.user.create({ data: { name, email, passwordHash, isSuperAdmin: true, emailVerifiedAt: new Date() } });
  await sendPasswordLink(user, "admin_invite");
  await adminLog(s.user, { action: "admin.admin_added", targetType: "admin", targetId: user.id, targetLabel: email }, req);
  return { ok: true, message: `Invitation emailed to ${email}. The link works for 48 hours.` };
});
