import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { hashPassword, hashToken, startAdminSession, startSession, validatePassword } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const POST = handler(async (req) => {
  await rateLimit(`reset:${clientIp(req)}`, 10, 3600);
  const b = await readBody(req);
  const password = validatePassword(b.password);
  const t = await prisma.authToken.findUnique({ where: { tokenHash: hashToken(str(b.token, 200)) } });
  if (!t || t.type !== "reset" || t.usedAt || t.expiresAt < new Date()) {
    throw new HttpError(400, "This reset link is invalid or has expired. Request a new one.");
  }
  const user = await prisma.user.findUnique({ where: { id: t.userId }, select: { isSuperAdmin: true, disabledAt: true, emailVerifiedAt: true } });
  if (!user || user.disabledAt) throw new HttpError(403, "This login has been turned off. Contact support.");
  if (user.isSuperAdmin && password.length < 12) throw new HttpError(400, "Admin passwords need at least 12 characters.");
  await prisma.$transaction([
    prisma.authToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
    // Bumping sessionVersion signs the user out on every other device.
    prisma.user.update({
      where: { id: t.userId },
      // The link arrived by email, so it also proves the address is theirs.
      data: { passwordHash: await hashPassword(password), sessionVersion: { increment: 1 }, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
    }),
  ]);
  // Platform admins get an admin session; everyone else a customer one.
  if (user.isSuperAdmin) {
    await startAdminSession(t.userId);
    return { ok: true, admin: true };
  }
  await startSession(t.userId);
  return { ok: true, admin: false };
});
