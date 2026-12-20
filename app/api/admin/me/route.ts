// The signed-in platform admin's own login: change password, sign out other sessions.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { checkPassword, hashPassword, requireSuperAdmin, startAdminSession, validatePassword } from "@/lib/auth";
import { adminLog } from "@/lib/admin";
import { rateLimit } from "@/lib/ratelimit";

export const POST = handler(async (req) => {
  const s = await requireSuperAdmin();
  const b = await readBody(req);
  const action = str(b.action, 30);
  if (action === "password") {
    await rateLimit(`admin-pw:${s.user.id}`, 5, 900);
    const me = await prisma.user.findUniqueOrThrow({ where: { id: s.user.id } });
    if (!(await checkPassword(typeof b.current === "string" ? b.current : "", me.passwordHash))) {
      throw new HttpError(400, "Your current password is wrong.");
    }
    const password = validatePassword(b.password);
    if (password.length < 12) throw new HttpError(400, "Admin passwords need at least 12 characters.");
    await prisma.user.update({ where: { id: me.id }, data: { passwordHash: await hashPassword(password), sessionVersion: { increment: 1 } } });
    await startAdminSession(me.id);
    await adminLog(s.user, { action: "admin.password_changed", targetType: "admin", targetId: me.id, targetLabel: me.email }, req);
    return { ok: true, message: "Password changed. Other sessions are signed out." };
  }
  if (action === "sign_out_others") {
    await prisma.user.update({ where: { id: s.user.id }, data: { sessionVersion: { increment: 1 } } });
    await startAdminSession(s.user.id);
    await adminLog(s.user, { action: "admin.sessions_revoked", targetType: "admin", targetId: s.user.id, targetLabel: s.user.email }, req);
    return { ok: true, message: "Every other session is signed out." };
  }
  throw new HttpError(400, "Unknown action.");
});
