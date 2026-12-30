// Appointments and the WhatsApp reminders customers get before them.
// Inside the 24-hour window a reminder is a message with Confirm / Reschedule buttons (free).
// Outside it, WhatsApp requires an approved template (chosen in Settings); its quick-reply buttons
// carry the appointment id, so a tap confirms the right booking.
import type { Appointment, Contact, Workspace } from "./generated/prisma/client";
import { prisma } from "./db";
import { logActivity, notify, recipientFor } from "./activity";
import { publish } from "./events";
import { countVars } from "./util";
import { sendButtons, sendTemplate, sendText, windowOpen } from "./messaging";

export const STATUSES = ["scheduled", "confirmed", "reschedule", "cancelled", "completed", "no_show"] as const;
export type ApptStatus = (typeof STATUSES)[number];
/** Reminders only go out for these. */
const ACTIVE: ApptStatus[] = ["scheduled", "confirmed"];

export const OFFSET_CHOICES = [
  { min: 2880, label: "2 days before" },
  { min: 1440, label: "1 day before" },
  { min: 240, label: "4 hours before" },
  { min: 120, label: "2 hours before" },
  { min: 60, label: "1 hour before" },
  { min: 30, label: "30 minutes before" },
];
const MAX_OFFSET = 7 * 24 * 60;
/** Up to this late, a reminder counts as on time. */
const STALE_MS = 45 * 60 * 1000;
/** A later one (the scheduler didn't run) still goes out if the customer has at least this long: it names the real date and time. */
const MIN_NOTICE_MS = 30 * 60 * 1000;
/** A late reminder also covers one that would follow within this time, so the customer doesn't get two in a row. */
const MERGE_MS = 60 * 60 * 1000;
/** How far back to look for appointments that started before their reminder could go out. */
const MISSED_LOOKBACK_MS = 24 * 3600 * 1000;

export const SUGGESTED_APPT_TEMPLATE = {
  name: "appointment_reminder",
  category: "UTILITY",
  language: "en_US",
  body: "Hi {{1}}, this is a reminder of your {{2}} with {{3}} on {{4}}. Location: {{5}}. Please tap Confirm, or Reschedule if you can't make it.",
  buttons: [
    { type: "QUICK_REPLY", text: "Confirm" },
    { type: "QUICK_REPLY", text: "Reschedule" },
  ],
};

export function parseOffsets(s: string | null | undefined) {
  return [...new Set((s || "").split(",").map((x) => Number(x.trim())))]
    .filter((n) => Number.isInteger(n) && n > 0 && n <= MAX_OFFSET)
    .sort((a, b) => b - a);
}
const doneSet = (s: string) => new Set(parseOffsets(s));

export function offsetLabel(min: number) {
  const known = OFFSET_CHOICES.find((o) => o.min === min);
  if (known) return known.label;
  if (min % 1440 === 0) return `${min / 1440} days before`;
  if (min % 60 === 0) return `${min / 60} hours before`;
  return `${min} minutes before`;
}

/** Offsets already in the past when booking: marked done so a booking 3 hours ahead doesn't get a "1 day before" reminder. */
export function initialDone(startsAt: Date, offsets: number[], now = new Date()) {
  return offsets.filter((o) => startsAt.getTime() - o * 60_000 <= now.getTime()).join(",");
}

/**
 * After reminders are switched on or new times are added in Settings: times that have already passed count as handled,
 * so changing a setting never sends a burst of messages.
 */
export async function skipPassedOffsets(workspaceId: string, offsets: number[], now = new Date()) {
  const list = await prisma.appointment.findMany({
    where: { workspaceId, startsAt: { gt: new Date(now.getTime() - MISSED_LOOKBACK_MS), lte: new Date(now.getTime() + MAX_OFFSET * 60_000) } },
    select: { id: true, startsAt: true, remindersDone: true },
  });
  for (const a of list) {
    const done = [...new Set([...doneSet(a.remindersDone), ...parseOffsets(initialDone(a.startsAt, offsets, now))])].join(",");
    if (done !== a.remindersDone) await prisma.appointment.updateMany({ where: { id: a.id, remindersDone: a.remindersDone }, data: { remindersDone: done } });
  }
}

/**
 * Which reminders to mark as handled now, which one to send (the latest due one), and whether it was missed:
 * its time passed while the scheduler wasn't running and it's too late to be useful.
 */
export function dueReminders(a: Pick<Appointment, "startsAt" | "remindersDone">, offsets: number[], now = new Date()) {
  const done = doneSet(a.remindersDone);
  const start = a.startsAt.getTime();
  const due = offsets.filter((o) => !done.has(o) && start - o * 60_000 <= now.getTime());
  const nothing = { due, send: null as number | null, missed: null as number | null };
  if (!due.length) return nothing;
  const latest = Math.min(...due);
  // One closer to the appointment was already handled, so this one no longer matters.
  if ([...done].some((o) => o < latest)) return nothing;
  const left = start - now.getTime();
  const late = now.getTime() - (start - latest * 60_000);
  if (left > 0 && late <= STALE_MS) return { ...nothing, send: latest };
  if (left < MIN_NOTICE_MS) return { ...nothing, missed: latest };
  const soon = offsets.filter((o) => o < latest && left - o * 60_000 <= MERGE_MS);
  return { due: [...due, ...soon], send: latest, missed: null };
}

export function whenText(d: Date, tz: string) {
  try {
    const date = d.toLocaleDateString("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short" });
    const time = d.toLocaleTimeString("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" });
    return `${date} at ${time}`;
  } catch {
    return d.toISOString();
  }
}

const firstName = (c: Pick<Contact, "name">) => (c.name || "there").split(/\s+/)[0]!;
const oneLine = (s: string, max = 200) => s.replace(/\s+/g, " ").trim().slice(0, max) || "-";

export function reminderText(a: Pick<Appointment, "title" | "startsAt" | "location">, c: Pick<Contact, "name">, ws: Pick<Workspace, "name" | "timezone">) {
  return [
    `Hi ${firstName(c)}, this is a reminder of your *${a.title}* with ${ws.name} on *${whenText(a.startsAt, ws.timezone)}*.`,
    a.location ? `📍 ${a.location}` : "",
    "Please confirm you can make it.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** {{1}} first name, {{2}} what, {{3}} business, {{4}} date and time, {{5}} location. */
export function reminderParams(
  a: Pick<Appointment, "title" | "startsAt" | "location">,
  c: Pick<Contact, "name">,
  ws: Pick<Workspace, "name" | "timezone">,
  count: number
) {
  const values = [firstName(c), a.title, ws.name, whenText(a.startsAt, ws.timezone), a.location || "as discussed"].map((v) => oneLine(v));
  return Array.from({ length: count }, (_, i) => values[i] ?? "-");
}

/** Payloads for a template's quick-reply buttons: the first that reads like "confirm" confirms, others ask to reschedule. */
export function buttonPayloads(buttonsJson: string, apptId: string) {
  let buttons: { type: string; text: string }[] = [];
  try {
    buttons = JSON.parse(buttonsJson || "[]");
  } catch {
    /* no buttons */
  }
  return buttons.map((b) =>
    b.type !== "QUICK_REPLY" ? "" : /confirm|yes|ok|coming|see you/i.test(b.text) ? `appt:confirm:${apptId}` : `appt:reschedule:${apptId}`
  );
}

type Full = Appointment & { contact: Contact; workspace: Workspace };
export type SendResult = { ok: boolean; how?: "buttons" | "text" | "template"; error?: string };

// ---------- "Booked", "moved" and "cancelled" messages ----------

export type ApptChange = "booked" | "moved" | "cancelled";

export function updateText(
  kind: ApptChange,
  a: Pick<Appointment, "title" | "startsAt" | "location">,
  c: Pick<Contact, "name">,
  ws: Pick<Workspace, "name" | "timezone">
) {
  const when = whenText(a.startsAt, ws.timezone);
  const what = `Hi ${firstName(c)}, your *${a.title}* with ${ws.name}`;
  if (kind === "cancelled") return `${what} on *${when}* has been cancelled.\n\nReply here if you'd like to book again.`;
  return [
    `${what} ${kind === "booked" ? "is booked for" : "has been moved to"} *${when}*.`,
    a.location ? `📍 ${a.location}` : "",
    "Reply here if you need to change it.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** {{1}} first name, {{2}} what, {{3}} business, {{4}} what happened, e.g. "booked for Mon, 21 Dec at 11:00 am". */
export function updateParams(
  kind: ApptChange,
  a: Pick<Appointment, "title" | "startsAt" | "location">,
  c: Pick<Contact, "name">,
  ws: Pick<Workspace, "name" | "timezone">,
  count: number
) {
  const when = whenText(a.startsAt, ws.timezone);
  const place = a.location ? ` (${a.location})` : "";
  const news = kind === "booked" ? `booked for ${when}${place}` : kind === "moved" ? `now on ${when}${place}` : `cancelled (it was on ${when})`;
  const values = [firstName(c), a.title, ws.name, news].map((v) => oneLine(v, 300));
  return Array.from({ length: count }, (_, i) => values[i] ?? "-");
}

/** Tells the customer their appointment was booked, moved or cancelled. */
export async function sendUpdate(a: Full, kind: ApptChange): Promise<SendResult> {
  const { contact, workspace: ws } = a;
  if (contact.optedOut) return { ok: false, error: "Customer opted out of WhatsApp messages." };
  try {
    if (windowOpen(contact)) {
      const msg = await sendText(ws, contact, updateText(kind, a, contact, ws), { appointmentId: a.id });
      return msg.status === "failed" ? { ok: false, error: msg.error || "WhatsApp didn't accept the message." } : { ok: true, how: "text" };
    }
    if (!ws.apptUpdateTemplateId) {
      return { ok: false, error: "The customer hasn't messaged in the last 24 hours, and no template for booking messages is chosen in Settings." };
    }
    const tpl = await prisma.template.findFirst({ where: { id: ws.apptUpdateTemplateId, workspaceId: ws.id } });
    if (!tpl) return { ok: false, error: "The booking message template was deleted. Choose another in Settings." };
    const msg = await sendTemplate(ws, contact, tpl, updateParams(kind, a, contact, ws, countVars(tpl.body)), { appointmentId: a.id });
    return msg.status === "failed" ? { ok: false, error: msg.error || "WhatsApp didn't accept the message." } : { ok: true, how: "template" };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// ---------- Reminders ----------

/** Sends one reminder now. Returns what happened, for the reminder status shown in the app. */
export async function sendReminder(a: Full): Promise<SendResult> {
  const { contact, workspace: ws } = a;
  if (contact.optedOut) return { ok: false, error: "Customer opted out of WhatsApp messages." };
  try {
    if (windowOpen(contact)) {
      const msg = await sendButtons(
        ws,
        contact,
        reminderText(a, contact, ws),
        [
          { id: `appt:confirm:${a.id}`, title: "Confirm ✅" },
          { id: `appt:reschedule:${a.id}`, title: "Reschedule" },
        ],
        { appointmentId: a.id }
      );
      if (msg.status === "failed") return { ok: false, error: msg.error || "WhatsApp didn't accept the message." };
      return { ok: true, how: "buttons" };
    }
    if (!ws.apptTemplateId) return { ok: false, error: "No reminder template chosen in Settings, and the customer hasn't messaged in the last 24 hours." };
    const tpl = await prisma.template.findFirst({ where: { id: ws.apptTemplateId, workspaceId: ws.id } });
    if (!tpl) return { ok: false, error: "The reminder template was deleted. Choose another in Settings." };
    const msg = await sendTemplate(ws, contact, tpl, reminderParams(a, contact, ws, countVars(tpl.body)), {
      appointmentId: a.id,
      buttonPayloads: buttonPayloads(tpl.buttons, a.id),
    });
    if (msg.status === "failed") return { ok: false, error: msg.error || "WhatsApp didn't accept the message." };
    return { ok: true, how: "template" };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

let running = false;

/** Run by the scheduler every 30 seconds. */
export async function sendDueAppointmentReminders(now = new Date()) {
  if (running) return 0;
  running = true;
  try {
    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      const list = await prisma.appointment.findMany({
        where: {
          status: { in: ACTIVE },
          startsAt: { gt: new Date(now.getTime() - MISSED_LOOKBACK_MS), lte: new Date(now.getTime() + MAX_OFFSET * 60_000) },
          workspace: { apptRemindersOn: true },
        },
        include: { contact: true, workspace: true },
        orderBy: { id: "asc" },
        take: 500,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      sent += await sendFor(list, now);
      if (list.length < 500) return sent;
      cursor = list.at(-1)!.id;
    }
  } finally {
    running = false;
  }
}

async function sendFor(list: Full[], now: Date) {
  let sent = 0;
  for (const a of list) {
    const { due, send, missed } = dueReminders(a, parseOffsets(a.workspace.apptReminderOffsets), now);
    if (!due.length) continue;
    // Claim first, so a second scheduler (web + worker) never sends the same reminder twice.
    const done = [...doneSet(a.remindersDone), ...due].join(",");
    const claimed = await prisma.appointment.updateMany({ where: { id: a.id, remindersDone: a.remindersDone, startsAt: a.startsAt, status: a.status }, data: { remindersDone: done } });
    // A customer who already confirmed doesn't need the missed one.
    if (!claimed.count || (send === null && (missed === null || a.status === "confirmed"))) continue;
    const r: SendResult =
      send !== null ? await sendReminder(a) : { ok: false, error: `The “${offsetLabel(missed!)}” reminder came up while automatic reminders weren't running.` };
    await prisma.appointment.update({
      where: { id: a.id },
      data: r.ok ? { lastRemindedAt: now, reminderError: "" } : { reminderError: r.error ?? "Not sent" },
    });
    publish({ workspaceId: a.workspaceId, type: "appointment", contactId: a.contactId });
    if (r.ok) {
      sent++;
      continue;
    }
    console.warn(`[appointments] Reminder for ${a.id} not sent: ${r.error}`);
    if (r.error === a.reminderError) continue; // the team already knows
    const to = await recipientFor(a.workspaceId, a.staffId, a.contact.assigneeId);
    if (to) {
      await notify(
        a.workspaceId,
        to,
        "appointment",
        `${a.contact.name || "+" + a.contact.phone} wasn't reminded about ${a.title}`,
        `${whenText(a.startsAt, a.workspace.timezone)}. ${r.error}`,
        `/inbox?c=${a.contactId}`
      ).catch((e) => console.error("Appointment notification failed", e));
    }
  }
  return sent;
}

// ---------- Customer answers ----------

const CONFIRM = new Set(["yes", "y", "yes!", "confirm", "confirmed", "ok", "okay", "sure", "done", "1", "👍", "✅", "haan", "ha", "ji", "yes i will come", "coming"]);
const RESCHEDULE = new Set(["reschedule", "no", "n", "2", "cancel", "change", "can't make it", "cant make it", "not coming"]);

/**
 * Handles a tap on Confirm / Reschedule (or a plain "yes" / "no" right after a reminder).
 * Returns true when the message was an answer, so automations don't also reply to it.
 */
export async function handleAppointmentReply(ws: Workspace, contact: Contact, body: string, payload?: string) {
  let appt: (Appointment & { staff: { name: string } | null }) | null = null;
  let action: "confirm" | "reschedule" | null = null;

  const m = payload?.match(/^appt:(confirm|reschedule):([\w-]+)$/);
  if (m) {
    action = m[1] as "confirm" | "reschedule";
    appt = await prisma.appointment.findFirst({ where: { id: m[2], workspaceId: ws.id, contactId: contact.id }, include: { staff: { select: { name: true } } } });
  } else {
    const word = body.trim().toLowerCase().replace(/[.!]+$/, "");
    action = CONFIRM.has(word) ? "confirm" : RESCHEDULE.has(word) ? "reschedule" : null;
    if (!action) return false;
    // Only right after a reminder, so an unrelated "ok" isn't taken as an answer.
    appt = await prisma.appointment.findFirst({
      where: {
        workspaceId: ws.id,
        contactId: contact.id,
        status: { in: ACTIVE },
        startsAt: { gt: new Date() },
        lastRemindedAt: { gt: new Date(Date.now() - 48 * 3600 * 1000) },
      },
      orderBy: { lastRemindedAt: "desc" },
      include: { staff: { select: { name: true } } },
    });
  }
  if (!appt || !action) return false;
  if (!ACTIVE.includes(appt.status as ApptStatus) || appt.startsAt.getTime() < Date.now()) {
    if (m) {
      await sendText(ws, contact, `Thanks! That booking is no longer active. Reply here if you'd like to book again.`).catch(() => {});
      return true;
    }
    return false;
  }

  const when = whenText(appt.startsAt, ws.timezone);
  const name = contact.name || "+" + contact.phone;
  const status: ApptStatus = action === "confirm" ? "confirmed" : "reschedule";
  await prisma.appointment.update({ where: { id: appt.id }, data: { status } });
  await logActivity(ws.id, contact.id, "appointment", action === "confirm" ? `confirmed “${appt.title}” on ${when}` : `asked to reschedule “${appt.title}” (${when})`, {
    name: "Customer",
  });
  const to = await recipientFor(ws.id, appt.staffId, contact.assigneeId);
  if (to) {
    await notify(
      ws.id,
      to,
      "appointment",
      action === "confirm" ? `${name} confirmed ${appt.title}` : `${name} wants to reschedule ${appt.title}`,
      when,
      `/inbox?c=${contact.id}`
    );
  }
  publish({ workspaceId: ws.id, type: "appointment", contactId: contact.id });
  // The customer just wrote, so the 24-hour window is open: acknowledge right away.
  const reply =
    action === "confirm"
      ? `Thank you, ${firstName(contact)}! You're confirmed for ${appt.title} on ${when}. See you then.`
      : `No problem, ${firstName(contact)}. Someone from our team will message you shortly to find a new time.`;
  await sendText(ws, contact, reply, { appointmentId: appt.id }).catch((e) => console.error("Appointment acknowledgement failed", e));
  return true;
}

/** Shown in the contact's history when someone books, moves or cancels an appointment. */
export function bookingDetail(verb: string, a: Pick<Appointment, "title" | "startsAt">, tz: string) {
  return `${verb} “${a.title}” for ${whenText(a.startsAt, tz)}`;
}

