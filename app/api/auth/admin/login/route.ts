// Platform admin sign-in. Separate from customer sign-in: only users flagged as platform admins
// get in, and they get the admin cookie, never the customer one.
import bcrypt from "bcryptjs";
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { checkPassword, startAdminSession } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { adminLog } from "@/lib/admin";

const DUMMY = bcrypt.hashSync("not-a-real-password", 12);

export const POST = handler(async (req) => {
  const b = await readBody(req);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  await rateLimit(`admin-login-ip:${clientIp(req)}`, 10, 900);
  await rateLimit(`admin-login:${email}`, 5, 900);

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await checkPassword(password, user?.passwordHash ?? DUMMY);
  // Same message whether the email is unknown, the password is wrong or the user isn't an admin.
  if (!user || !ok || !user.isSuperAdmin) throw new HttpError(401, "Incorrect email or password.");
  await startAdminSession(user.id);
  await adminLog(user, { action: "admin.signed_in", targetType: "admin", targetId: user.id, targetLabel: user.email }, req);
  return { ok: true };
});
