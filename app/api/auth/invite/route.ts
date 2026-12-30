// Accepting a team invite. New users set their name + password; existing users sign in first.
import { handler, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { getSession, hashPassword, hashToken, startSession, validatePassword } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export const POST = handler(async (req) => {
  await rateLimit(`invite:${clientIp(req)}`, 20, 3600);
  const b = await readBody(req);
  const invite = await prisma.invite.findUnique({
    where: { tokenHash: hashToken(str(b.token, 200)) },
    include: { workspace: true },
  });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    throw new HttpError(400, "This invite link is invalid or has expired. Ask your admin for a new one.");
  }

  // The invite link was emailed to this address, so using it confirms it. Without email set up,
  // admins pass the link on by hand and it proves nothing.
  const emailVerifiedAt = process.env.SMTP_URL ? new Date() : null;
  let user = await prisma.user.findUnique({ where: { email: invite.email } });
  if (user) {
    const s = await getSession();
    if (s?.user.id !== user.id) {
      throw new HttpError(401, `Sign in as ${invite.email} first, then open the invite link again.`);
    }
    if (!user.emailVerifiedAt && emailVerifiedAt) await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt } });
  } else {
    const name = str(b.name, 100);
    if (!name) throw new HttpError(400, "Please enter your name.");
    user = await prisma.user.create({
      data: { email: invite.email, name, passwordHash: await hashPassword(validatePassword(b.password)), emailVerifiedAt },
    });
  }

  await prisma.$transaction([
    prisma.membership.upsert({
      where: { userId_workspaceId: { userId: user.id, workspaceId: invite.workspaceId } },
      create: { userId: user.id, workspaceId: invite.workspaceId, role: invite.role },
      update: {},
    }),
    prisma.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } }),
  ]);
  await clearCache(invite.workspaceId, "stats"); // the team tables list every member
  await startSession(user.id, invite.workspaceId);
  await audit({
    accountId: invite.workspace.accountId,
    workspaceId: invite.workspaceId,
    user,
    action: "member.joined",
    detail: `${user.email} as ${invite.role}`,
    req,
  });
  return { ok: true };
});
