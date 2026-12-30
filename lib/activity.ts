// Customer history (Activity) and personal notifications.
import { prisma } from "./db";
import { publish } from "./events";
import { emailDueReminders, type DueTask } from "./reminderEmails";
import { whatsappDueReminders } from "./staffWhatsApp";

export type ActivityType =
  | "created"
  | "stage"
  | "assigned"
  | "status"
  | "tag_added"
  | "tag_removed"
  | "task_added"
  | "task_done"
  | "opted_out"
  | "opted_in"
  | "deal"
  | "appointment";

export type Actor = { userId?: string | null; name: string };

/** Records one event in a contact's history. Never throws: history must not break the action itself. */
export async function logActivity(
  workspaceId: string,
  contactId: string,
  type: ActivityType,
  detail: string,
  actor: Actor | null
) {
  try {
    await prisma.activity.create({
      data: { workspaceId, contactId, type, detail: detail.slice(0, 300), userId: actor?.userId ?? null, actor: actor?.name ?? "" },
    });
  } catch (e) {
    console.error("logActivity failed", e);
  }
}

/** Logs the differences between a contact before and after an update. */
export async function logContactChanges(
  before: { id: string; workspaceId: string; stageId: string | null; assigneeId: string | null; status: string; tags: string; optedOut: boolean; dealValue: number },
  after: Partial<typeof before>,
  actor: Actor | null
) {
  const ws = before.workspaceId;
  const jobs: Promise<unknown>[] = [];
  if (after.stageId !== undefined && after.stageId !== before.stageId) {
    const s = after.stageId ? await prisma.stage.findUnique({ where: { id: after.stageId }, select: { name: true } }) : null;
    jobs.push(logActivity(ws, before.id, "stage", s?.name ?? "No stage", actor));
  }
  if (after.assigneeId !== undefined && after.assigneeId !== before.assigneeId) {
    const u = after.assigneeId ? await prisma.user.findUnique({ where: { id: after.assigneeId }, select: { name: true } }) : null;
    jobs.push(logActivity(ws, before.id, "assigned", u?.name ?? "Unassigned", actor));
    if (after.assigneeId && after.assigneeId !== actor?.userId) {
      jobs.push(notifyAssigned(ws, before.id, after.assigneeId, actor));
    }
  }
  if (after.status !== undefined && after.status !== before.status) {
    jobs.push(logActivity(ws, before.id, "status", after.status, actor));
  }
  if (after.tags !== undefined && after.tags !== before.tags) {
    const was = new Set(before.tags.split(",").filter(Boolean));
    const now = new Set(after.tags.split(",").filter(Boolean));
    for (const t of now) if (!was.has(t)) jobs.push(logActivity(ws, before.id, "tag_added", t, actor));
    for (const t of was) if (!now.has(t)) jobs.push(logActivity(ws, before.id, "tag_removed", t, actor));
  }
  if (after.optedOut !== undefined && after.optedOut !== before.optedOut) {
    jobs.push(logActivity(ws, before.id, after.optedOut ? "opted_out" : "opted_in", "", actor));
  }
  if (after.dealValue !== undefined && after.dealValue !== before.dealValue) {
    jobs.push(logActivity(ws, before.id, "deal", String(after.dealValue), actor));
  }
  await Promise.all(jobs);
}

export async function notify(
  workspaceId: string,
  userId: string,
  kind: "task_due" | "assigned" | "appointment",
  title: string,
  body: string,
  link: string
) {
  const n = await prisma.notification.create({ data: { workspaceId, userId, type: kind, title, body: body.slice(0, 300), link } });
  publish({ workspaceId, type: "notification", userId, notification: { id: n.id, title, body: n.body, link, kind } });
  return n;
}

/**
 * Who hears about something in a workspace: the first candidate who is still on the team,
 * otherwise the workspace owner, so nothing with nobody assigned goes unnoticed.
 */
export async function recipientFor(workspaceId: string, ...candidates: (string | null | undefined)[]) {
  const members = await prisma.membership.findMany({
    where: { workspaceId },
    select: { userId: true, role: true },
    orderBy: { createdAt: "asc" },
  });
  return pickRecipient(members, candidates);
}

export function pickRecipient(members: { userId: string; role: string }[], candidates: (string | null | undefined)[]) {
  const chosen = candidates.find((id) => id && members.some((m) => m.userId === id));
  return chosen ?? (members.find((m) => m.role === "owner") ?? members.find((m) => m.role === "admin") ?? members[0])?.userId ?? null;
}

async function notifyAssigned(workspaceId: string, contactId: string, userId: string, actor: Actor | null) {
  const c = await prisma.contact.findUnique({ where: { id: contactId }, select: { name: true, phone: true, lastMessagePreview: true } });
  if (!c) return;
  const who = c.name || "+" + c.phone;
  await notify(
    workspaceId,
    userId,
    "assigned",
    `${actor?.name ? actor.name + " assigned" : "Assigned"} ${who} to you`,
    c.lastMessagePreview,
    `/inbox?c=${contactId}`
  );
}

/** Sends "follow-up due" notifications for tasks that just came due. Run by the scheduler every 30 seconds. */
export async function sendDueReminders(now = new Date()) {
  const due = await prisma.task.findMany({
    where: { done: false, remindedAt: null, dueAt: { lte: now } },
    include: {
      contact: { select: { id: true, name: true, phone: true, assigneeId: true } },
      workspace: { select: { id: true, name: true, timezone: true } },
    },
    orderBy: { dueAt: "asc" },
    take: 200,
  });
  let sent = 0;
  const emails = new Map<string, DueTask[]>();
  for (const t of due) {
    // Claim first so two schedulers (web + worker) never double-send.
    const claimed = await prisma.task.updateMany({ where: { id: t.id, remindedAt: null }, data: { remindedAt: now } });
    if (!claimed.count) continue;
    // Skip reminders that are more than a day old (e.g. the server was down): the task list already shows them as overdue.
    if (now.getTime() - t.dueAt.getTime() > 24 * 3600 * 1000) continue;
    const to = await recipientFor(t.workspaceId, t.assigneeId, t.contact.assigneeId);
    if (!to) continue;
    const contactName = t.contact.name || "+" + t.contact.phone;
    await notify(t.workspaceId, to, "task_due", `Follow-up due: ${t.title}`, contactName, `/inbox?c=${t.contactId}`);
    const list = emails.get(to) ?? [];
    list.push({ id: t.id, title: t.title, dueAt: t.dueAt, contactId: t.contactId, contactName, workspace: t.workspace });
    emails.set(to, list);
    sent++;
  }
  await Promise.all([
    emailDueReminders(emails).catch((e) => console.error("Reminder email error", e)),
    whatsappDueReminders(emails).catch((e) => console.error("WhatsApp reminder error", e)),
  ]);
  return sent;
}
