// Follow-up reminder emails: one when a follow-up comes due, and a morning summary.
// Only sent to confirmed addresses. Both are per person and can be turned off from the menu under their name or with the link in the email.
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "./db";
import { appUrl, sendEmail } from "./email";
import { APP_NAME } from "./brand";
import { whatsappMorningSummary } from "./staffWhatsApp";

export type EmailPref = "reminders" | "digest";
export const DIGEST_HOUR = 8;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET must be set (32+ characters) in production");
  return "dev-only-secret-change-me-0123456789";
}
const sign = (userId: string, kind: EmailPref) => createHmac("sha256", secret()).update(`unsubscribe:${userId}:${kind}`).digest("base64url");

export function unsubscribeUrl(userId: string, kind: EmailPref) {
  return `${appUrl()}/api/email/unsubscribe?u=${encodeURIComponent(userId)}&k=${kind}&s=${sign(userId, kind)}`;
}
export function verifyUnsubscribe(userId: string, kind: string, sig: string): kind is EmailPref {
  if (kind !== "reminders" && kind !== "digest") return false;
  const a = Buffer.from(sign(userId, kind));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A link that switches to the right workspace before opening the page. */
export const openUrl = (workspaceId: string, to: string) => `${appUrl()}/go?ws=${encodeURIComponent(workspaceId)}&to=${encodeURIComponent(to)}`;

export function localParts(d: Date, tz: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d);
  } catch {
    return localParts(d, "UTC");
  }
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const day = `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}-${parts.find((p) => p.type === "day")!.value}`;
  return { day, hour: get("hour"), minute: get("minute"), second: get("second") };
}

const fmtWhen = (d: Date, tz: string) => {
  try {
    return d.toLocaleString("en-IN", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return d.toISOString();
  }
};
const fmtTime = (d: Date, tz: string) => {
  try {
    return d.toLocaleTimeString("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  } catch {
    return d.toISOString();
  }
};

export type DueTask = {
  id: string;
  title: string;
  dueAt: Date;
  contactId: string;
  contactName: string;
  workspace: { id: string; name: string; timezone: string };
};

/** One email per person for the follow-ups that just came due (several at once are grouped). */
export async function emailDueReminders(byUser: Map<string, DueTask[]>) {
  if (!byUser.size) return 0;
  const users = await prisma.user.findMany({
    where: { id: { in: [...byUser.keys()] }, emailReminders: true, emailVerifiedAt: { not: null } },
    select: { id: true, email: true, name: true, _count: { select: { memberships: true } } },
  });
  let sent = 0;
  for (const u of users) {
    const tasks = byUser.get(u.id)!;
    const many = u._count.memberships > 1;
    const first = tasks[0]!;
    const one = tasks.length === 1;
    const items = tasks.slice(0, 15).map((t) => ({
      text: t.title,
      note: [t.contactName, `due ${fmtWhen(t.dueAt, t.workspace.timezone)}`, many ? t.workspace.name : ""].filter(Boolean).join(" · "),
    }));
    if (tasks.length > 15) items.push({ text: `+ ${tasks.length - 15} more`, note: "" });
    await sendEmail(
      u.email,
      one ? `Follow-up due: ${first.title}` : `${tasks.length} follow-ups due now`,
      one ? "A follow-up is due" : `${tasks.length} follow-ups are due`,
      [`Hi ${u.name.split(" ")[0]}, ${one ? `it's time to follow up with ${first.contactName}.` : "these follow-ups need your attention:"}`],
      one
        ? { label: "Open conversation", url: openUrl(first.workspace.id, `/inbox?c=${first.contactId}`) }
        : { label: "Open follow-ups", url: openUrl(first.workspace.id, "/tasks") },
      {
        items: one ? [] : items,
        footer: `You get these because follow-up reminder emails are on in ${APP_NAME}.`,
        unsubscribeUrl: unsubscribeUrl(u.id, "reminders"),
      }
    );
    sent++;
  }
  return sent;
}

let lastDigestCheck = 0;

/**
 * Morning summary at 8 AM in each person's (first workspace's) timezone: overdue follow-ups and those due today.
 * Checked every few minutes by the scheduler; each person gets at most one a day, even with several schedulers.
 */
export async function sendMorningDigests(now = new Date(), force = false) {
  if (!force && now.getTime() - lastDigestCheck < 5 * 60_000) return 0;
  lastDigestCheck = now.getTime();
  let sent = 0;
  let cursor: string | undefined;
  for (;;) {
    const users = await prisma.user.findMany({
      where: { OR: [{ emailDigest: true, emailVerifiedAt: { not: null } }, { whatsappDigest: true, phone: { not: "" } }], memberships: { some: {} } },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        emailDigest: true,
        emailVerifiedAt: true,
        whatsappDigest: true,
        lastDigestOn: true,
        memberships: { select: { role: true, workspace: { select: { id: true, name: true, timezone: true } } }, orderBy: { createdAt: "asc" } },
      },
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!users.length) break;
    cursor = users.at(-1)!.id;
    for (const u of users) {
      const home = u.memberships[0]!.workspace;
      const tz = home.timezone || "UTC";
      const local = localParts(now, tz);
      // 8 AM to noon: a server that was down at 8 still sends it, but nobody gets "good morning" at night.
      if (local.hour < DIGEST_HOUR || local.hour >= DIGEST_HOUR + 4 || u.lastDigestOn === local.day) continue;
      // Claim today's summary before building it, so a second scheduler skips this person.
      const claimed = await prisma.user.updateMany({ where: { id: u.id, lastDigestOn: u.lastDigestOn }, data: { lastDigestOn: local.day } });
      if (!claimed.count) continue;
      const endOfDay = new Date(now.getTime() + ((23 - local.hour) * 3600 + (59 - local.minute) * 60 + (60 - local.second)) * 1000);
      const tasks = await prisma.task.findMany({
        where: {
          done: false,
          dueAt: { lt: endOfDay },
          workspaceId: { in: u.memberships.map((m) => m.workspace.id) },
          OR: [
            { assigneeId: u.id },
            { assigneeId: null, contact: { assigneeId: u.id } },
            // Nobody is assigned: the workspace owner hears about it.
            { assigneeId: null, contact: { assigneeId: null }, workspaceId: { in: u.memberships.filter((m) => m.role === "owner").map((m) => m.workspace.id) } },
          ],
        },
        include: { contact: { select: { name: true, phone: true } }, workspace: { select: { name: true } } },
        orderBy: { dueAt: "asc" },
        take: 101,
      });
      if (!tasks.length) continue;
      const overdue = tasks.filter((t) => t.dueAt < now);
      const today = tasks.filter((t) => t.dueAt >= now);
      const many = u.memberships.length > 1;
      const item = (t: (typeof tasks)[number], late: boolean) => ({
        text: t.title,
        warn: late,
        note: [
          t.contact.name || "+" + t.contact.phone,
          late ? `overdue since ${fmtWhen(t.dueAt, tz)}` : `today ${fmtTime(t.dueAt, tz)}`,
          many ? t.workspace.name : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
      const items = [...overdue.map((t) => item(t, true)), ...today.map((t) => item(t, false))].slice(0, 20);
      const total = tasks.length > 100 ? "100+" : String(tasks.length);
      if (tasks.length > 20) items.push({ text: `+ ${tasks.length > 100 ? "more" : tasks.length - 20 + " more"}`, warn: false, note: "" });
      const summary = [overdue.length ? `${overdue.length} overdue` : "", today.length ? `${today.length} due today` : ""].filter(Boolean).join(", ");
      if (u.whatsappDigest && u.phone) {
        await whatsappMorningSummary(
          u,
          tasks.map((t) => ({ title: t.title, contactName: t.contact.name || "+" + t.contact.phone, dueAt: t.dueAt, workspaceId: t.workspaceId })),
          many,
          now
        ).catch((e) => console.error("WhatsApp morning summary error", e));
      }
      if (!u.emailDigest || !u.emailVerifiedAt) {
        sent++;
        continue;
      }
      await sendEmail(
        u.email,
        `Your follow-ups today: ${summary}`,
        `Good morning, ${u.name.split(" ")[0]}`,
        [`You have ${total} follow-up${total === "1" ? "" : "s"} to handle today (${summary}).`],
        { label: "Open follow-ups", url: openUrl(home.id, "/tasks") },
        {
          items,
          footer: `A summary arrives at ${DIGEST_HOUR} AM on days you have follow-ups.`,
          unsubscribeUrl: unsubscribeUrl(u.id, "digest"),
        }
      );
      sent++;
    }
    if (users.length < 500) break;
  }
  return sent;
}
