import type { Account } from "./generated/prisma/client";
import { prisma } from "./db";
import { HttpError } from "./errors";
import { accountAccess } from "./plans";
import { getPlan } from "./planStore";

export function assertActive(account: Account) {
  const a = accountAccess(account);
  if (!a.active) throw new HttpError(402, a.reason!);
}

export const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
};

export async function usage(accountId: string) {
  const workspaceIds = (
    await prisma.workspace.findMany({ where: { accountId }, select: { id: true } })
  ).map((w) => w.id);
  const [members, invites, contacts, broadcasts] = await Promise.all([
    prisma.membership.findMany({
      where: { workspaceId: { in: workspaceIds } },
      select: { userId: true },
      distinct: ["userId"],
    }),
    prisma.invite.findMany({
      where: { workspaceId: { in: workspaceIds }, acceptedAt: null, expiresAt: { gt: new Date() } },
      select: { email: true },
      distinct: ["email"],
    }),
    prisma.contact.count({ where: { workspaceId: { in: workspaceIds } } }),
    prisma.message.count({
      where: { workspaceId: { in: workspaceIds }, broadcastId: { not: null }, createdAt: { gte: monthStart() } },
    }),
  ]);
  return {
    workspaces: workspaceIds.length,
    seats: members.length + invites.length,
    contacts,
    broadcastsPerMonth: broadcasts,
  };
}

export type LimitKey = "workspaces" | "seats" | "contacts" | "broadcastsPerMonth";

const LABEL: Record<LimitKey, [string, string]> = {
  workspaces: ["workspace", "workspaces"],
  seats: ["team member", "team members"],
  contacts: ["contact", "contacts"],
  broadcastsPerMonth: ["broadcast message this month", "broadcast messages this month"],
};

/** Throws 402 if adding `adding` would exceed the account's plan limit. */
export async function assertLimit(account: Account, key: LimitKey, adding = 1) {
  const plan = await getPlan(account.plan);
  const used = (await usage(account.id))[key];
  const limit = plan.limits[key];
  if (used + adding > limit) {
    throw new HttpError(
      402,
      `Your ${plan.name} plan allows ${limit.toLocaleString()} ${LABEL[key][limit === 1 ? 0 : 1]} (you have ${used.toLocaleString()}). Upgrade your plan in Billing to add more.`
    );
  }
}
