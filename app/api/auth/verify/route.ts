// Confirms an email address from the emailed link. A button press, not the page visit, calls this:
// mail scanners open links on their own and would otherwise use them up.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { hashToken } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const POST = handler(async (req) => {
  await rateLimit(`verify:${clientIp(req)}`, 20, 3600);
  const b = await readBody(req);
  const t = await prisma.authToken.findUnique({
    where: { tokenHash: hashToken(str(b.token, 200)) },
    include: { user: { select: { email: true, emailVerifiedAt: true } } },
  });
  if (t?.type === "verify" && t.user.emailVerifiedAt) return { ok: true, email: t.user.email }; // clicked twice
  if (!t || t.type !== "verify" || t.usedAt || t.expiresAt < new Date()) {
    throw new HttpError(400, "This link is invalid or has expired. Sign in and send yourself a new one from the top of the page.");
  }
  const now = new Date();
  await prisma.$transaction([
    prisma.authToken.update({ where: { id: t.id }, data: { usedAt: now } }),
    prisma.user.update({ where: { id: t.userId }, data: { emailVerifiedAt: now } }),
  ]);
  return { ok: true, email: t.user.email };
});
