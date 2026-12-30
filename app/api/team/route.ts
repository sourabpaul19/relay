// Invite a teammate by email. They set their own password via the invite link.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { newToken, requireApi } from "@/lib/auth";
import { assertActive, assertLimit } from "@/lib/limits";
import { appUrl, sendEmail } from "@/lib/email";
import { assertVerified } from "@/lib/verify";
import { audit } from "@/lib/audit";
import { APP_NAME } from "@/lib/brand";

export const POST = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  assertActive(account);
  assertVerified(user, "invite your team");
  const b = await readBody(req);
  const email = str(b.email, 200).toLowerCase();
  const role = b.role === "admin" ? "admin" : "agent";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    const m = await prisma.membership.findUnique({
      where: { userId_workspaceId: { userId: existing.id, workspaceId: workspace.id } },
    });
    if (m) throw new HttpError(409, "That person is already on this workspace.");
  }
  // A seat is a distinct person across the account; people already in another workspace don't count again.
  const alreadySeated =
    existing &&
    (await prisma.membership.count({ where: { userId: existing.id, workspace: { accountId: account.id } } })) > 0;
  if (!alreadySeated) await assertLimit(account, "seats");

  await prisma.invite.deleteMany({ where: { workspaceId: workspace.id, email, acceptedAt: null } });
  const { token, hash } = newToken();
  await prisma.invite.create({
    data: {
      workspaceId: workspace.id,
      email,
      role,
      tokenHash: hash,
      invitedBy: user.id,
      expiresAt: new Date(Date.now() + 7 * 86400000),
    },
  });
  const link = `${appUrl()}/invite?token=${token}`;
  await sendEmail(
    email,
    `${user.name} invited you to ${workspace.name} on ${APP_NAME}`,
    `Join ${workspace.name}`,
    [`${user.name} invited you to help manage WhatsApp conversations for ${workspace.name} as ${role === "admin" ? "an admin" : "an agent"}.`, "The link works for 7 days."],
    { label: "Accept invite", url: link }
  );
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "member.invited", detail: `${email} as ${role}`, req });
  // The link is returned so admins can share it directly if email isn't configured.
  return { ok: true, link: process.env.SMTP_URL ? undefined : link };
});
