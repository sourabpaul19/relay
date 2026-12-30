// Email confirmation: a link sent at sign-up proves the person owns the address.
// Until then the trial works, but nothing that could reach strangers does (team invites, live broadcasts).
import { prisma } from "./db";
import { newToken } from "./auth";
import { HttpError } from "./errors";
import { appUrl, sendEmail } from "./email";
import { APP_NAME } from "./brand";

export const VERIFY_DAYS = 3;

/** Without SMTP_URL no link can arrive, so nobody is asked to confirm or held back. */
export const needsVerification = (user: { emailVerified: boolean }) => !user.emailVerified && !!process.env.SMTP_URL;

export function assertVerified(user: { emailVerified: boolean }, what: string) {
  if (needsVerification(user)) {
    throw new HttpError(403, `Confirm your email address before you ${what}. Open the link we emailed you, or send a new one from the top of the page.`);
  }
}

async function verifyLink(userId: string) {
  const { token, hash } = newToken();
  await prisma.authToken.create({
    data: { userId, type: "verify", tokenHash: hash, expiresAt: new Date(Date.now() + VERIFY_DAYS * 86400_000) },
  });
  return `${appUrl()}/verify-email?token=${token}`;
}

const IGNORE = "If you didn't sign up, you can ignore this email.";

/** Sends the link again. Returns whether the email was accepted for delivery. */
export async function sendVerifyEmail(user: { id: string; email: string }) {
  return sendEmail(
    user.email,
    `Confirm your email for ${APP_NAME}`,
    "Confirm your email address",
    [`Confirm that ${user.email} is yours to finish setting up ${APP_NAME}.`, `The link works for ${VERIFY_DAYS} days. ${IGNORE}`],
    { label: "Confirm email", url: await verifyLink(user.id) }
  );
}

/** The first email after sign-up: welcome and confirmation in one. */
export async function sendWelcomeEmail(user: { id: string; email: string; name: string }, business: string, trialDays: number) {
  return sendEmail(
    user.email,
    `Welcome to ${APP_NAME}: confirm your email`,
    `Welcome, ${user.name.split(" ")[0]}!`,
    [
      `Your ${trialDays}-day free trial of ${APP_NAME} has started for ${business}.`,
      "Please confirm your email address with the button below. Then connect your WhatsApp Business number in Settings; until you do, you can try everything in sandbox mode.",
      `The link works for ${VERIFY_DAYS} days. ${IGNORE}`,
    ],
    { label: "Confirm email", url: await verifyLink(user.id) }
  );
}
