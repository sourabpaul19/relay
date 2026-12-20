// Follow-up reminders sent to staff on WhatsApp, from the workspace's own business number.
// WhatsApp only allows free-form messages within 24 hours of the person's last message to that number.
// Outside that window a pre-approved template is required (chosen in Settings).
import { prisma } from "./db";
import { isLive, sendTemplate, sendText, type WaCreds } from "./whatsapp";
import { countVars } from "./util";
import { appUrl } from "./email";
import type { DueTask } from "./reminderEmails";

export const SUGGESTED_TEMPLATE = {
  name: "staff_follow_up_reminder",
  category: "UTILITY",
  language: "en_US",
  body: "Hi {{1}}, follow-up reminder: {{2}} with {{3}}, due {{4}}. Open it here: {{5}}",
};

type Ws = WaCreds & { id: string; name: string; timezone: string; staffTemplateId: string | null };
export type StaffSendResult = { mode: "sandbox" | "text" | "template" | "skipped"; reason?: string };

const WINDOW_MS = 24 * 3600 * 1000;
// Template parameters can't contain new lines, tabs or long runs of spaces.
const param = (s: string, max = 300) => s.replace(/\s+/g, " ").trim().slice(0, max) || "-";

const when = (d: Date, tz: string) => {
  try {
    return d.toLocaleString("en-IN", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return d.toISOString();
  }
};

export function reminderText(firstName: string, tasks: DueTask[], tz: string, link: string) {
  if (tasks.length === 1) {
    const t = tasks[0]!;
    return `⏰ *Follow-up due*\n\n*${t.title}*\nCustomer: ${t.contactName}\nDue: ${when(t.dueAt, tz)}\n\nOpen: ${link}`;
  }
  const lines = tasks.slice(0, 10).map((t) => `• ${t.title} (${t.contactName})`);
  if (tasks.length > 10) lines.push(`• +${tasks.length - 10} more`);
  return `⏰ *${tasks.length} follow-ups are due*, ${firstName}\n\n${lines.join("\n")}\n\nOpen: ${link}`;
}

/** Values for the template's {{1}}…{{n}}: first name, what, customer, when, link. */
export function reminderParams(firstName: string, tasks: DueTask[], tz: string, link: string, count: number) {
  const one = tasks.length === 1;
  const values = [
    firstName,
    one ? tasks[0]!.title : `${tasks.length} follow-ups (${tasks.map((t) => t.title).join("; ")})`,
    one ? tasks[0]!.contactName : [...new Set(tasks.map((t) => t.contactName))].join(", "),
    when(tasks[0]!.dueAt, tz),
    link,
  ].map((v, i) => param(v, i === 1 || i === 2 ? 200 : 300));
  return Array.from({ length: count }, (_, i) => values[i] ?? "-");
}

/** Sends one reminder for these tasks (all in one workspace) to one staff member. */
/** Sends one message to a staff member: a normal message inside the 24-hour window, otherwise the approved template. */
async function deliver(ws: Ws, phone: string, text: string, params: (count: number) => string[], now: Date): Promise<StaffSendResult> {
  if (!isLive(ws)) {
    console.log(`\n[whatsapp] (sandbox: ${ws.name} isn't connected; not sent)\nTo: +${phone}\n${text}\n`);
    return { mode: "sandbox" };
  }
  // Inside the 24-hour window: a normal message (free, no template needed).
  const recent = await prisma.contact.findFirst({
    where: { workspaceId: ws.id, phone, lastInboundAt: { gt: new Date(now.getTime() - WINDOW_MS) } },
    select: { id: true },
  });
  if (recent) {
    await sendText(ws, phone, text);
    return { mode: "text" };
  }
  if (!ws.staffTemplateId) return { mode: "skipped", reason: "No reminder template is chosen in Settings, and this person hasn't messaged the business number in the last 24 hours." };
  const t = await prisma.template.findFirst({ where: { id: ws.staffTemplateId, workspaceId: ws.id } });
  if (!t || t.status !== "APPROVED") return { mode: "skipped", reason: "The staff reminder template isn't approved by WhatsApp yet." };
  await sendTemplate(ws, phone, { name: t.name, language: t.language, bodyParams: params(countVars(t.body)) });
  return { mode: "template" };
}

export async function sendStaffReminder(ws: Ws, user: { name: string; phone: string }, tasks: DueTask[], now = new Date()): Promise<StaffSendResult> {
  const first = user.name.split(" ")[0] || user.name;
  const link =
    tasks.length === 1
      ? `${appUrl()}/go?ws=${ws.id}&to=${encodeURIComponent(`/inbox?c=${tasks[0]!.contactId}`)}`
      : `${appUrl()}/go?ws=${ws.id}&to=%2Ftasks`;
  return deliver(ws, user.phone, reminderText(first, tasks, ws.timezone, link), (n) => reminderParams(first, tasks, ws.timezone, link, n), now);
}

// ---------- Morning summary ----------

export type SummaryItem = { title: string; contactName: string; dueAt: Date };

const names = (list: string[]) => {
  const u = [...new Set(list)];
  return u.length <= 3 ? u.join(", ") : `${u.slice(0, 2).join(", ")} and ${u.length - 2} more`;
};
const countText = (overdue: number, today: number) =>
  [overdue ? `${overdue} overdue` : "", today ? `${today} due today` : ""].filter(Boolean).join(", ");

export function summaryText(firstName: string, wsName: string, items: SummaryItem[], now: Date, tz: string, link: string, showWs: boolean) {
  const overdue = items.filter((i) => i.dueAt < now);
  const today = items.filter((i) => i.dueAt >= now);
  const time = (d: Date) => {
    try {
      return d.toLocaleTimeString("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" });
    } catch {
      return d.toISOString();
    }
  };
  const lines = [
    ...overdue.map((i) => `🔴 ${i.title} (${i.contactName}) · overdue since ${when(i.dueAt, tz)}`),
    ...today.map((i) => `🕘 ${i.title} (${i.contactName}) · ${time(i.dueAt)}`),
  ];
  const shown = lines.slice(0, 15);
  if (lines.length > 15) shown.push(`+${lines.length - 15} more`);
  return [
    `☀️ *Good morning, ${firstName}*`,
    `Your follow-ups for today${showWs ? ` in ${wsName}` : ""}: ${countText(overdue.length, today.length)}`,
    "",
    ...shown,
    "",
    `Open: ${link}`,
  ].join("\n");
}

/** Values for the template: {{1}} first name, {{2}} "5 follow-ups (2 overdue, 3 due today)", {{3}} customers, {{4}} "today", {{5}} link. */
export function summaryParams(firstName: string, items: SummaryItem[], now: Date, link: string, count: number) {
  const overdue = items.filter((i) => i.dueAt < now).length;
  const values = [
    firstName,
    `${items.length} follow-up${items.length === 1 ? "" : "s"} (${countText(overdue, items.length - overdue)})`,
    names(items.map((i) => i.contactName)),
    "today",
    link,
  ].map((v) => param(v, 200));
  return Array.from({ length: count }, (_, i) => values[i] ?? "-");
}

/** One morning summary per workspace (each sends from its own number). */
export async function whatsappMorningSummary(
  user: { name: string; phone: string },
  tasks: (SummaryItem & { workspaceId: string })[],
  showWs: boolean,
  now = new Date()
) {
  const first = user.name.split(" ")[0] || user.name;
  const byWs = new Map<string, typeof tasks>();
  for (const t of tasks) byWs.set(t.workspaceId, [...(byWs.get(t.workspaceId) ?? []), t]);
  let sent = 0;
  for (const [wsId, items] of byWs) {
    const ws = await prisma.workspace.findUnique({
      where: { id: wsId },
      select: { id: true, name: true, timezone: true, staffTemplateId: true, waPhoneNumberId: true, waAccessToken: true, waBusinessAccountId: true },
    });
    if (!ws) continue;
    const link = `${appUrl()}/go?ws=${ws.id}&to=%2Ftasks`;
    try {
      const r = await deliver(ws, user.phone, summaryText(first, ws.name, items, now, ws.timezone, link, showWs), (n) => summaryParams(first, items, now, link, n), now);
      if (r.mode === "skipped") console.warn(`[whatsapp] Morning summary to ${user.name} skipped: ${r.reason}`);
      else sent++;
    } catch (e) {
      console.error(`[whatsapp] Morning summary to ${user.name} failed:`, (e as Error).message);
    }
  }
  return sent;
}

/** Called by the reminder scheduler with each person's newly due follow-ups. */
export async function whatsappDueReminders(byUser: Map<string, DueTask[]>) {
  if (!byUser.size) return 0;
  const users = await prisma.user.findMany({
    where: { id: { in: [...byUser.keys()] }, whatsappReminders: true, phone: { not: "" } },
    select: { id: true, name: true, phone: true },
  });
  let sent = 0;
  for (const u of users) {
    // Each workspace sends from its own number.
    const groups = new Map<string, DueTask[]>();
    for (const t of byUser.get(u.id)!) groups.set(t.workspace.id, [...(groups.get(t.workspace.id) ?? []), t]);
    for (const [wsId, tasks] of groups) {
      const ws = await prisma.workspace.findUnique({
        where: { id: wsId },
        select: { id: true, name: true, timezone: true, staffTemplateId: true, waPhoneNumberId: true, waAccessToken: true, waBusinessAccountId: true },
      });
      if (!ws) continue;
      try {
        const r = await sendStaffReminder(ws, u, tasks);
        if (r.mode === "skipped") console.warn(`[whatsapp] Staff reminder to ${u.name} skipped: ${r.reason}`);
        else sent++;
      } catch (e) {
        console.error(`[whatsapp] Staff reminder to ${u.name} failed:`, (e as Error).message);
      }
    }
  }
  return sent;
}

