import bcrypt from "bcryptjs";
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { checkPassword, startSession } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";

// Constant-time-ish failure path: compare against a dummy hash when the user doesn't exist,
// so response time doesn't reveal which emails have accounts.
const DUMMY = bcrypt.hashSync("not-a-real-password", 12);

export const POST = handler(async (req) => {
  const b = await readBody(req);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  await rateLimit(`login-ip:${clientIp(req)}`, 30, 900);
  await rateLimit(`login:${email}`, 8, 900);

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await checkPassword(password, user?.passwordHash ?? DUMMY);
  if (!user || !ok) throw new HttpError(401, "Incorrect email or password.");

  // Platform admins have their own sign-in page and never enter the customer app.
  if (user.isSuperAdmin) throw new HttpError(403, "This is a platform admin account. Sign in at /admin/login.");
  if (user.disabledAt) throw new HttpError(403, "This login has been turned off. Contact your account owner or support.");
  await startSession(user.id);
  return { ok: true };
});
