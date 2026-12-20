import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { newToken } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { appUrl, sendEmail } from "@/lib/email";
import { APP_NAME } from "@/lib/brand";

// Always answers OK so the endpoint can't be used to discover which emails have accounts.
export const POST = handler(async (req) => {
  const email = str((await readBody(req)).email, 200).toLowerCase();
  await rateLimit(`forgot-ip:${clientIp(req)}`, 10, 3600);
  await rateLimit(`forgot:${email}`, 3, 3600);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) {
    const { token, hash } = newToken();
    await prisma.authToken.create({
      data: { userId: user.id, type: "reset", tokenHash: hash, expiresAt: new Date(Date.now() + 3600 * 1000) },
    });
    await sendEmail(
      email,
      `Reset your ${APP_NAME} password`,
      "Reset your password",
      [
        `Someone (hopefully you) asked to reset the password for ${email}.`,
        "This link works for 1 hour. If you didn't ask for it, you can ignore this email.",
      ],
      { label: "Choose a new password", url: `${appUrl()}/reset-password?token=${token}` }
    );
  }
  return { ok: true };
});
