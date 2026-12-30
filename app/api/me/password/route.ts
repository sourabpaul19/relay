// The signed-in person changes their own password.
import { after } from "next/server";
import { handler, readBody } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { checkPassword, getSession, hashPassword, startSession, validatePassword } from "@/lib/auth";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";
import { appUrl, sendEmail } from "@/lib/email";
import { APP_NAME } from "@/lib/brand";

export const POST = handler(async (req) => {
  const s = await getSession();
  if (!s) throw new HttpError(401, "Not signed in");
  await rateLimit(`user-pw:${s.user.id}`, 5, 900);
  const b = await readBody(req);
  const me = await prisma.user.findUniqueOrThrow({ where: { id: s.user.id }, select: { id: true, passwordHash: true } });
  const current = typeof b.current === "string" ? b.current : "";
  if (!(await checkPassword(current, me.passwordHash))) throw new HttpError(400, "Your current password is wrong.");
  const password = validatePassword(b.password);
  if (password === current) throw new HttpError(400, "Choose a password that's different from your current one.");
  await prisma.$transaction([
    // Bumping sessionVersion signs them out on every other device.
    prisma.user.update({ where: { id: me.id }, data: { passwordHash: await hashPassword(password), sessionVersion: { increment: 1 } } }),
    // A reset link sent earlier must not be able to change it again.
    prisma.authToken.updateMany({ where: { userId: me.id, type: "reset", usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  await startSession(me.id); // this browser stays signed in
  if (s.account) await audit({ accountId: s.account.id, workspaceId: s.workspace?.id, user: s.user, action: "user.password_changed", req });
  after(() =>
    sendEmail(
      s.user.email,
      `Your ${APP_NAME} password was changed`,
      "Your password was changed",
      ["Your password was just changed, and every other device was signed out.", "If this wasn't you, choose a new password right away."],
      { label: "Reset my password", url: `${appUrl()}/forgot-password` }
    )
  );
  return { ok: true };
});
