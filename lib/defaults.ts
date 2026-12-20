import { prisma } from "./db";
import { TRIAL_DAYS } from "./plans";

export const DEFAULT_STAGES = [
  { name: "New lead", color: "#3b82f6" },
  { name: "Contacted", color: "#8b5cf6" },
  { name: "Qualified", color: "#f59e0b" },
  { name: "Proposal sent", color: "#ec4899" },
  { name: "Won", color: "#10b981" },
  { name: "Lost", color: "#94a3b8" },
];

/** New workspace with default pipeline and starter automations. */
export function createWorkspace(accountId: string, userId: string, name: string) {
  return prisma.workspace.create({
    data: {
      name,
      accountId,
      memberships: { create: { userId, role: "owner" } },
      stages: { create: DEFAULT_STAGES.map((s, i) => ({ ...s, position: i })) },
      automations: {
        create: [
          {
            name: "Welcome new contacts",
            trigger: "first_message",
            replyText: "Hi {{first_name}}! 👋 Thanks for messaging {{business}}. A team member will reply shortly.",
            assignToId: "round_robin",
          },
          {
            name: "Away message",
            trigger: "away",
            replyText: "Thanks for your message! We're closed right now and will get back to you during business hours.",
          },
        ],
      },
      quickReplies: {
        create: [
          { shortcut: "thanks", body: "Thank you for reaching out! Is there anything else I can help you with?" },
          { shortcut: "hours", body: "We're open Monday to Saturday, 9am to 6pm." },
        ],
      },
    },
  });
}

/** Signup: a new paying account (on a free trial) with its first workspace. */
export async function createAccount(userId: string, name: string) {
  const account = await prisma.account.create({
    data: {
      name,
      ownerId: userId,
      plan: "trial",
      status: "trialing",
      trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86400000),
    },
  });
  const workspace = await createWorkspace(account.id, userId, name);
  return { account, workspace };
}
