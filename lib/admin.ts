// Platform admin helpers: the admin activity log and emailed password links.
import { prisma } from "./db";
import { newToken } from "./auth";
import { clientIp } from "./ratelimit";
import { appUrl, sendEmail } from "./email";
import { APP_NAME } from "./brand";

export const PAGE_SIZE = 50;

/** Records what a platform admin did. Never throws. */
export async function adminLog(
  admin: { id: string; name: string },
  e: { action: string; targetType?: string; targetId?: string | null; targetLabel?: string; detail?: string },
  req?: Request
) {
  try {
    await prisma.adminEvent.create({
      data: {
        adminId: admin.id,
        adminName: admin.name,
        action: e.action,
        targetType: e.targetType ?? "",
        targetId: e.targetId ?? null,
        targetLabel: (e.targetLabel ?? "").slice(0, 200),
        detail: (e.detail ?? "").slice(0, 500),
        ip: req ? clientIp(req) : null,
      },
    });
  } catch (err) {
    console.error("admin log failed", err);
  }
}

/** Human wording for admin and customer activity actions. */
export const ACTION_LABELS: Record<string, string> = {
  "admin.signed_in": "Signed in",
  "admin.account_updated": "Changed account",
  "admin.account_plan": "Changed plan",
  "admin.account_status": "Changed status",
  "admin.account_trial": "Extended trial",
  "admin.account_grant": "Granted paid days",
  "admin.account_renamed": "Renamed account",
  "admin.account_suspended": "Suspended account",
  "admin.account_reactivated": "Reactivated account",
  "admin.account_deleted": "Deleted account",
  "admin.note_added": "Added a note",
  "admin.note_deleted": "Deleted a note",
  "admin.user_reset_link": "Sent a password link",
  "admin.user_signed_out": "Signed a user out everywhere",
  "admin.user_disabled": "Turned off a login",
  "admin.user_enabled": "Turned a login back on",
  "admin.user_email_confirmed": "Confirmed a user's email",
  "admin.admin_added": "Added a platform admin",
  "admin.admin_removed": "Removed a platform admin",
  "admin.plan_created": "Created a plan",
  "admin.plan_edited": "Edited a plan",
  "admin.plan_deleted": "Deleted a plan",
  "admin.razorpay_saved": "Changed Razorpay settings",
  "admin.razorpay_mode": "Switched payment mode",
  "admin.password_changed": "Changed own password",
  "admin.sessions_revoked": "Signed out other sessions",
};

export const actionLabel = (a: string) => ACTION_LABELS[a] ?? a.replace(/^[a-z]+\./, "").replace(/_/g, " ");

/**
 * Emails a one-time link to choose a password (used for resets and for new admins).
 * Returns when it expires. Without SMTP_URL the email is printed in the server log.
 */
export async function sendPasswordLink(user: { id: string; email: string; name: string }, kind: "reset" | "admin_invite") {
  const hours = kind === "admin_invite" ? 48 : 24;
  const { token, hash } = newToken();
  await prisma.authToken.create({
    data: { userId: user.id, type: "reset", tokenHash: hash, expiresAt: new Date(Date.now() + hours * 3600_000) },
  });
  const url = `${appUrl()}/reset-password?token=${token}`;
  if (kind === "admin_invite") {
    await sendEmail(
      user.email,
      `You're a platform admin on ${APP_NAME}`,
      "Set up your admin login",
      [
        `Hi ${user.name}, you've been added as a platform admin on ${APP_NAME}.`,
        `Choose a password with the button below, then sign in at ${appUrl()}/admin/login. The link works for ${hours} hours.`,
      ],
      { label: "Choose a password", url }
    );
  } else {
    await sendEmail(
      user.email,
      `Reset your ${APP_NAME} password`,
      "Reset your password",
      [
        `Our support team sent you this link to choose a new password for ${user.email}.`,
        `It works for ${hours} hours. If you didn't ask for it, you can ignore this email.`,
      ],
      { label: "Choose a new password", url }
    );
  }
  return new Date(Date.now() + hours * 3600_000);
}

export function pageOf(v: string | undefined) {
  const n = Number(v);
  return Number.isInteger(n) && n > 1 && n < 10000 ? n : 1;
}
