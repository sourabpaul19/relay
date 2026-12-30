// Core messaging engine: outbound sends, inbound handling, status updates, automations.
import type { Account, Automation, Contact, Media, Message, Template, Workspace } from "./generated/prisma/client";
import { logActivity, logContactChanges } from "./activity";
import { clearCache } from "./cache";
import { prisma } from "./db";
import { HttpError } from "./errors";
import * as wa from "./whatsapp";
import { publish } from "./events";
import { accountAccess } from "./plans";
import { loadFile, saveFile, kindForMime, WA_AUDIO, WA_IMAGE, WA_VIDEO } from "./storage";
import { optCommand } from "./optOut";
import { MAX_ATTEMPTS, isTemporaryWaError } from "./waErrors";
import { addTagTo, mediaLabel, renderTemplate, type MediaKind } from "./util";

export const WINDOW_MS = 24 * 60 * 60 * 1000;

/** WhatsApp only allows free-form messages within 24h of the customer's last message. */
export const windowOpen = (c: Pick<Contact, "lastInboundAt">) =>
  !!c.lastInboundAt && Date.now() - new Date(c.lastInboundAt).getTime() < WINDOW_MS;

const preview = (s: string) => s.replace(/\s+/g, " ").slice(0, 120);

/** Replaces {{name}}, {{first_name}}, {{company}}, {{phone}}, {{email}}, {{business}}. */
export function personalize(
  text: string,
  c: Pick<Contact, "name" | "company" | "phone" | "email">,
  ws: Pick<Workspace, "name">
) {
  const map: Record<string, string> = {
    name: c.name || "there",
    first_name: (c.name || "there").split(/\s+/)[0]!,
    company: c.company || "",
    phone: "+" + c.phone,
    email: c.email || "",
    business: ws.name,
  };
  return text.replace(/\{\{\s*(name|first_name|company|phone|email|business)\s*\}\}/gi, (_, k: string) =>
    map[k.toLowerCase()] ?? ""
  );
}

async function accountOf(ws: Workspace): Promise<Account> {
  const a = await prisma.account.findUnique({ where: { id: ws.accountId } });
  if (!a) throw new HttpError(500, "Workspace has no account");
  return a;
}

async function assertCanSend(ws: Workspace, contact: Contact) {
  const access = accountAccess(await accountOf(ws));
  if (!access.active) throw new HttpError(402, access.reason!);
  if (contact.optedOut) throw new HttpError(400, "This contact opted out of messages.");
}

type SendOpts = {
  senderId?: string;
  broadcastId?: string;
  automationId?: string;
  appointmentId?: string;
  /** Unique per workspace: a second send with the same id fails before anything reaches WhatsApp. */
  requestId?: string;
  replyTo?: Pick<Message, "id" | "waMessageId"> | null;
  /** Sends this failed message again instead of adding a new one to the chat. */
  resendId?: string;
};

/** The WhatsApp id to quote, if the quoted message really exists on WhatsApp (not a sandbox or internal one). */
const quoteId = (m?: Pick<Message, "waMessageId"> | null) => (m?.waMessageId && !m.waMessageId.startsWith("sandbox.") ? m.waMessageId : null);

async function deliver(
  ws: Workspace,
  contact: Contact,
  input: { kind: string; body: string; templateName?: string; mediaId?: string } & SendOpts,
  send: () => Promise<string>
) {
  const { replyTo, resendId, ...data } = input;
  // Response-time tracking: a human reply ends the customer's wait.
  const human = !!data.senderId;
  const responseTimeSecs =
    human && contact.waitingSince
      ? Math.max(0, Math.round((Date.now() - new Date(contact.waitingSince).getTime()) / 1000))
      : undefined;

  let msg: { id: string };
  if (resendId) {
    // Only a failed message, and only once: a second run finds it "queued" already.
    const again = await prisma.message.updateMany({
      where: { id: resendId, contactId: contact.id, status: "failed" },
      data: { status: "queued", error: null, waMessageId: null, createdAt: new Date(), body: data.body },
    });
    if (!again.count) throw new HttpError(409, "This message is already being sent.");
    msg = { id: resendId };
  } else {
    msg = await prisma.message.create({
      data: { workspaceId: ws.id, contactId: contact.id, direction: "out", status: "queued", responseTimeSecs, replyToId: replyTo?.id, ...data },
    });
  }
  const live = wa.isLive(ws);
  let update: { status: string; waMessageId?: string; error?: string };
  try {
    const waId = live ? await send() : `sandbox.${msg.id}`;
    update = { status: "sent", waMessageId: waId || undefined };
  } catch (e) {
    update = { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
  const saved = await prisma.message.update({ where: { id: msg.id }, data: update });
  await prisma.contact.update({
    where: { id: contact.id },
    data: {
      lastMessageAt: new Date(),
      lastMessagePreview: preview(data.body),
      ...(human && update.status === "sent" ? { waitingSince: null } : {}),
    },
  });
  await clearCache(ws.id, "stats");
  publish({ workspaceId: ws.id, type: "message", contactId: contact.id });
  if (!live && saved.status === "sent") simulateReceipts(ws.id, contact.id, saved.id);
  return saved;
}

/** Sandbox mode: fake delivery/read receipts so the UI behaves like production. */
function simulateReceipts(workspaceId: string, contactId: string, id: string) {
  const step = (from: string, to: string, ms: number) =>
    setTimeout(() => {
      prisma.message
        .updateMany({ where: { id, status: from }, data: { status: to } })
        .then(() => clearCache(workspaceId, "stats"))
        .then(() => publish({ workspaceId, type: "status", contactId }))
        .catch(() => {});
    }, ms);
  step("sent", "delivered", 1500);
  step("delivered", "read", 4000);
}

function assertWindow(contact: Contact) {
  if (!windowOpen(contact)) {
    throw new HttpError(
      400,
      "The 24-hour reply window is closed. Send an approved template to restart the conversation."
    );
  }
}

export async function sendText(ws: Workspace, contact: Contact, text: string, opts: SendOpts = {}) {
  await assertCanSend(ws, contact);
  assertWindow(contact);
  return deliver(ws, contact, { kind: "text", body: text, ...opts }, () => wa.sendText(ws, contact.phone, text, quoteId(opts.replyTo)));
}

/** Text with reply buttons (inside the 24-hour window). The chat shows the button labels under the text. */
export async function sendButtons(ws: Workspace, contact: Contact, text: string, buttons: { id: string; title: string }[], opts: SendOpts = {}) {
  await assertCanSend(ws, contact);
  assertWindow(contact);
  const body = `${text}\n\n${buttons.map((b) => `[ ${b.title} ]`).join("  ")}`;
  return deliver(ws, contact, { kind: "text", body, ...opts }, () => wa.sendButtons(ws, contact.phone, text, buttons));
}

/** Uploads a stored file to Meta once and caches the media id. */
async function ensureWaMedia(ws: Workspace, media: Media) {
  if (media.waMediaId) return media.waMediaId;
  const data = await loadFile(media.storageKey);
  const id = await wa.uploadMedia(ws, data, media.mimeType, media.fileName);
  await prisma.media.update({ where: { id: media.id }, data: { waMediaId: id } });
  return id;
}

/** WhatsApp only renders certain formats inline; everything else goes as a document. */
export function waKind(media: Pick<Media, "mimeType">): "image" | "video" | "audio" | "document" {
  const m = media.mimeType.split(";")[0]!;
  if (WA_IMAGE.includes(m)) return "image";
  if (WA_VIDEO.includes(m)) return "video";
  if (WA_AUDIO.includes(m)) return "audio";
  return "document";
}

export async function sendMedia(ws: Workspace, contact: Contact, media: Media, caption: string, opts: SendOpts = {}) {
  await assertCanSend(ws, contact);
  assertWindow(contact);
  const kind = waKind(media);
  const voice = media.kind === "voice" && kind === "audio";
  const text = voice ? "" : caption.trim(); // WhatsApp audio has no caption
  const body = text || mediaLabel(voice ? "voice" : kind === "document" ? "document" : media.kind, media.fileName);
  return deliver(ws, contact, { kind: "media", body, mediaId: media.id, ...opts }, async () =>
    wa.sendMedia(ws, contact.phone, kind, await ensureWaMedia(ws, media), text, media.fileName, voice, quoteId(opts.replyTo))
  );
}

export const MEDIA_HEADERS = ["IMAGE", "VIDEO", "DOCUMENT"];

export function assertTemplateUsable(ws: Workspace, tpl: Template) {
  if (wa.isLive(ws) && tpl.status !== "APPROVED") {
    throw new HttpError(400, `Template "${tpl.name}" is ${tpl.status.toLowerCase()}, not approved by Meta yet.`);
  }
}

export async function sendTemplate(
  ws: Workspace,
  contact: Contact,
  tpl: Template,
  vars: string[],
  opts: SendOpts & { headerMedia?: Media | null; buttonPayloads?: string[] } = {}
) {
  await assertCanSend(ws, contact);
  assertTemplateUsable(ws, tpl);
  const { headerMedia, buttonPayloads, ...rest } = opts;
  const needsMedia = MEDIA_HEADERS.includes(tpl.headerType);
  if (needsMedia && !headerMedia) {
    throw new HttpError(400, `Template "${tpl.name}" needs a ${tpl.headerType.toLowerCase()} header file.`);
  }
  const body = [tpl.headerType === "TEXT" ? tpl.headerText : "", renderTemplate(tpl.body, vars), tpl.footer]
    .filter(Boolean)
    .join("\n\n");
  return deliver(
    ws,
    contact,
    { kind: "template", body, templateName: tpl.name, mediaId: needsMedia ? headerMedia!.id : undefined, ...rest },
    () => postTemplate(ws, contact.phone, tpl, vars, needsMedia ? headerMedia! : null, buttonPayloads)
  );
}

async function postTemplate(ws: Workspace, phone: string, tpl: Template, vars: string[], headerMedia: Media | null, buttonPayloads?: string[]) {
  return wa.sendTemplate(ws, phone, {
    name: tpl.name,
    language: tpl.language,
    bodyParams: vars,
    buttonPayloads,
    header: headerMedia
      ? {
          kind: tpl.headerType.toLowerCase() as "image" | "video" | "document",
          waMediaId: await ensureWaMedia(ws, headerMedia),
          fileName: headerMedia.fileName,
        }
      : undefined,
  });
}

/** Sends a template straight to a team member's number, without a contact or a chat message. Does nothing in sandbox mode. */
export async function sendTemplateCopy(
  ws: Workspace,
  to: Pick<Contact, "name" | "company" | "phone" | "email">,
  tpl: Template,
  variables: string[],
  headerMedia: Media | null
) {
  if (wa.isLive(ws)) await postTemplate(ws, to.phone, tpl, variables.map((v) => personalize(v, to, ws)), headerMedia);
}

// ---------- Inbound ----------

export type Inbound = {
  from: string;
  name?: string;
  body: string;
  kind?: string;
  waMessageId?: string;
  media?: { waMediaId: string; mime?: string; fileName?: string; kind?: MediaKind };
  /** Sandbox simulator only: a file already uploaded to this workspace. */
  storedMediaId?: string;
  /** WhatsApp id of the message the customer swiped to reply to. */
  replyToWaId?: string;
  /** Sandbox simulator only: our id of the message being replied to. */
  replyToId?: string;
  /** Id of the button the customer tapped (template quick reply or interactive reply button). */
  buttonPayload?: string;
};

/** Customer reacted to (or removed a reaction from) one of the messages in their chat. */
export async function handleReaction(ws: Workspace, r: { from: string; waMessageId?: string; messageId?: string; emoji: string }) {
  const contact = await prisma.contact.findUnique({ where: { workspaceId_phone: { workspaceId: ws.id, phone: r.from } } });
  if (!contact) return null;
  const target = await prisma.message.findFirst({
    where: { contactId: contact.id, ...(r.messageId ? { id: r.messageId } : { waMessageId: r.waMessageId ?? "-" }) },
  });
  if (!target) return null; // reaction to a message we never stored: nothing to attach it to
  const emoji = r.emoji.trim().slice(0, 16) || null;
  await prisma.message.update({ where: { id: target.id }, data: { customerReaction: emoji } });
  publish({
    workspaceId: ws.id,
    type: "message",
    contactId: contact.id,
    ...(emoji ? { inbound: { name: contact.name || "+" + contact.phone, preview: `Reacted ${emoji} to “${preview(target.body).slice(0, 60)}”` } } : {}),
  });
  return contact;
}

/** A team member reacts to a message. On WhatsApp messages the reaction is sent to the customer; on notes it stays internal. */
export async function sendReaction(ws: Workspace, contact: Contact, msg: Message, emoji: string, user: { name: string }) {
  const value = emoji.trim().slice(0, 16);
  if (msg.kind !== "note") {
    const waId = quoteId(msg);
    if (wa.isLive(ws)) {
      if (!waId) throw new HttpError(400, "This message can't be reacted to on WhatsApp.");
      await assertCanSend(ws, contact);
      assertWindow(contact);
      await wa.sendReaction(ws, contact.phone, waId, value);
    }
  }
  const saved = await prisma.message.update({
    where: { id: msg.id },
    data: { teamReaction: value || null, teamReactionBy: value ? user.name : null },
  });
  publish({ workspaceId: ws.id, type: "message", contactId: contact.id });
  return saved;
}

/** Downloads a file a customer sent from Meta into our storage. Returns the updated record. */
export async function fetchInboundMedia(ws: Workspace, media: Media) {
  if (media.storageKey) return media;
  if (!media.waMediaId || !wa.isLive(ws)) throw new Error("This file is no longer available.");
  const { data, mime } = await wa.downloadMedia(ws, media.waMediaId);
  const storageKey = await saveFile(ws.id, data, mime, media.fileName);
  return prisma.media.update({
    where: { id: media.id },
    data: { storageKey, mimeType: mime.split(";")[0]!.trim(), size: data.length },
  });
}

export async function handleInbound(ws: Workspace, m: Inbound) {
  if (m.waMessageId) {
    const dup = await prisma.message.findUnique({ where: { waMessageId: m.waMessageId } });
    if (dup) return prisma.contact.findUnique({ where: { id: dup.contactId } });
  }

  let contact = await prisma.contact.findUnique({
    where: { workspaceId_phone: { workspaceId: ws.id, phone: m.from } },
  });
  const isNew = !contact;
  if (!contact) {
    const first = await prisma.stage.findFirst({ where: { workspaceId: ws.id }, orderBy: { position: "asc" } });
    contact = await prisma.contact.create({
      data: { workspaceId: ws.id, phone: m.from, name: m.name || "", stageId: first?.id },
    });
    await clearCache(ws.id, "contacts");
  }

  // Copy media from Meta onto our storage (Meta's links expire after 5 minutes, its media ids after 7 days).
  // If the download fails, the record is kept without a file and fetched again when someone opens it.
  let mediaId: string | undefined;
  if (m.storedMediaId) {
    const own = await prisma.media.findFirst({ where: { id: m.storedMediaId, workspaceId: ws.id } });
    mediaId = own?.id;
  } else if (m.media && wa.isLive(ws)) {
    const mime = (m.media.mime || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
    const rec = await prisma.media.create({
      data: {
        workspaceId: ws.id,
        kind: m.media.kind || kindForMime(mime),
        mimeType: mime,
        fileName: (m.media.fileName || "").replace(/[^\w.\- ()]/g, "_").slice(0, 120),
        storageKey: "",
        waMediaId: m.media.waMediaId,
      },
    });
    mediaId = rec.id;
    try {
      await fetchInboundMedia(ws, rec);
    } catch (e) {
      console.error("Inbound media download failed; will retry when opened", e);
    }
  }

  let replyToId: string | undefined;
  if (m.replyToWaId || m.replyToId) {
    const quoted = await prisma.message.findFirst({
      where: { contactId: contact.id, ...(m.replyToId ? { id: m.replyToId } : { waMessageId: m.replyToWaId }) },
      select: { id: true },
    });
    replyToId = quoted?.id;
  }

  await prisma.message.create({
    data: {
      workspaceId: ws.id,
      contactId: contact.id,
      direction: "in",
      kind: m.kind || "text",
      body: m.body,
      waMessageId: m.waMessageId,
      mediaId,
      replyToId,
      status: "received",
    },
  });

  const cmd = optCommand(m.body);
  const wasOptedOut = contact.optedOut;
  const now = new Date();
  contact = await prisma.contact.update({
    where: { id: contact.id },
    data: {
      name: contact.name || m.name || "",
      lastInboundAt: now,
      lastMessageAt: now,
      lastMessagePreview: preview(m.body),
      waitingSince: contact.waitingSince ?? now,
      unread: { increment: 1 },
      status: "open",
      optedOut: cmd === "STOP" ? true : cmd === "START" ? false : contact.optedOut,
    },
  });
  // STOP and START change who a broadcast reaches.
  await clearCache(ws.id, contact.optedOut !== wasOptedOut ? "contacts" : "stats");
  publish({
    workspaceId: ws.id,
    type: "message",
    contactId: contact.id,
    inbound: { name: contact.name || "+" + contact.phone, preview: preview(m.body) },
  });
  if (contact.optedOut !== wasOptedOut) {
    await logActivity(ws.id, contact.id, contact.optedOut ? "opted_out" : "opted_in", `Replied “${preview(m.body).slice(0, 60)}”`, { name: "Customer" });
  }

  // "Confirm" / "Reschedule" answers to appointment reminders are handled here instead of by automations.
  const { handleAppointmentReply } = await import("./appointments");
  const handled = await handleAppointmentReply(ws, contact, m.body, m.buttonPayload).catch((e) => {
    console.error("Appointment reply error", e);
    return false;
  });

  if (!handled && !contact.optedOut && accountAccess(await accountOf(ws)).active) {
    await runAutomations(ws, contact, m.body, isNew);
  }
  return contact;
}

/** Meta's delivery error as text, with its code kept so it can be explained (lib/waErrors.ts). */
export function statusErrorText(err: { code?: number; title?: string; message?: string; error_data?: { details?: string } }) {
  const text = err.error_data?.details || err.message || err.title || "Delivery failed";
  return err.code && !text.includes(`(#${err.code})`) ? `(#${err.code}) ${text}` : text;
}

const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

export async function handleStatus(ws: Pick<Workspace, "id">, s: {
  id: string;
  status: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}) {
  const msg = await prisma.message.findUnique({ where: { waMessageId: s.id } });
  if (!msg || msg.workspaceId !== ws.id) return;
  if ((STATUS_RANK[s.status] ?? -1) <= (STATUS_RANK[msg.status] ?? -1)) return; // never downgrade
  const err = s.errors?.[0];
  await prisma.message.update({
    where: { id: msg.id },
    data: {
      status: s.status,
      error: err ? statusErrorText(err) : undefined,
    },
  });
  if (s.status === "failed" && msg.broadcastId && err && isTemporaryWaError(statusErrorText(err))) {
    // The scheduler sends it again in a minute (lib/jobs.ts).
    await prisma.broadcastRecipient.updateMany({
      where: {
        broadcastId: msg.broadcastId,
        contactId: msg.contactId,
        attempts: { lt: MAX_ATTEMPTS },
        broadcast: { status: { in: ["sending", "sent"] } },
      },
      data: { status: "retry", retryAt: new Date(Date.now() + 60_000) },
    });
  }
  await clearCache(msg.workspaceId, "stats");
  publish({ workspaceId: msg.workspaceId, type: "status", contactId: msg.contactId });
}

// ---------- Automations ----------

export function isBusinessHours(
  ws: Pick<Workspace, "timezone" | "hoursStart" | "hoursEnd" | "workingDays">,
  at = new Date()
) {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(at);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = fmt(ws.timezone || "UTC");
  } catch {
    parts = fmt("UTC");
  }
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    parts.find((p) => p.type === "weekday")?.value ?? "Mon"
  );
  const days = ws.workingDays.split(",").filter(Boolean).map(Number);
  return days.includes(day) && hour >= ws.hoursStart && hour < ws.hoursEnd;
}

/** "contains" matches whole words or phrases ("hi" matches "hi there", not "this"); "exact" matches the whole message. */
export function keywordMatch(a: Pick<Automation, "keywords" | "matchType">, text: string) {
  const t = text.trim().toLowerCase();
  return a.keywords
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
    .some((k) => {
      if (a.matchType === "exact") return t === k;
      const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "u").test(t);
    });
}

/** Picks the team member with the fewest open conversations. */
async function roundRobin(workspaceId: string) {
  const members = await prisma.membership.findMany({ where: { workspaceId }, select: { userId: true } });
  if (!members.length) return null;
  const loads = await prisma.contact.groupBy({
    by: ["assigneeId"],
    where: { workspaceId, status: { not: "closed" }, assigneeId: { in: members.map((m) => m.userId) } },
    _count: true,
  });
  const load = (id: string) => loads.find((l) => l.assigneeId === id)?._count ?? 0;
  const min = Math.min(...members.map((m) => load(m.userId)));
  const candidates = members.filter((m) => load(m.userId) === min);
  return candidates[Math.floor(Math.random() * candidates.length)]!.userId;
}

async function runAutomations(ws: Workspace, contact: Contact, text: string, isNew: boolean) {
  const autos = await prisma.automation.findMany({
    where: { workspaceId: ws.id, enabled: true },
    orderBy: { createdAt: "asc" },
  });
  const fire: Automation[] = [];
  if (isNew) fire.push(...autos.filter((a) => a.trigger === "first_message"));
  const kw = autos.find((a) => a.trigger === "keyword" && keywordMatch(a, text));
  if (kw) fire.push(kw);
  if (!kw && !isBusinessHours(ws)) {
    const away = autos.find((a) => a.trigger === "away");
    if (away) {
      const recent = await prisma.message.findFirst({
        where: { contactId: contact.id, automationId: away.id, createdAt: { gte: new Date(Date.now() - 12 * 3600 * 1000) } },
      });
      if (!recent) fire.push(away);
    }
  }
  for (const a of fire) {
    try {
      contact = await applyAutomation(ws, contact, a);
    } catch (e) {
      console.error(`Automation "${a.name}" failed`, e);
    }
  }
}

async function applyAutomation(ws: Workspace, contact: Contact, a: Automation) {
  const data: { tags?: string; stageId?: string; assigneeId?: string } = {};
  if (a.addTag) data.tags = addTagTo(contact.tags, a.addTag);
  if (a.stageId) data.stageId = a.stageId;
  if (a.assignToId === "round_robin") {
    if (!contact.assigneeId) {
      const id = await roundRobin(ws.id);
      if (id) data.assigneeId = id;
    }
  } else if (a.assignToId) {
    const m = await prisma.membership.findFirst({ where: { workspaceId: ws.id, userId: a.assignToId } });
    if (m) data.assigneeId = a.assignToId;
  }
  const actor = { name: `Automation: ${a.name}` };
  if (Object.keys(data).length) {
    const before = contact;
    contact = await prisma.contact.update({ where: { id: contact.id }, data });
    await clearCache(ws.id, data.tags === undefined ? "stats" : "contacts");
    await logContactChanges(before, contact, actor);
  }
  if (a.followUpHours && a.followUpHours > 0) {
    const title = personalize(a.followUpTitle || "Follow up with {{first_name}}", contact, ws).slice(0, 200);
    await prisma.task.create({
      data: {
        workspaceId: ws.id,
        contactId: contact.id,
        title,
        dueAt: new Date(Date.now() + a.followUpHours * 3600 * 1000),
        assigneeId: contact.assigneeId,
      },
    });
    await logActivity(ws.id, contact.id, "task_added", title, actor);
  }
  if (a.replyText) {
    await sendText(ws, contact, personalize(a.replyText, contact, ws), { automationId: a.id });
  }
  await prisma.automation.update({ where: { id: a.id }, data: { runs: { increment: 1 } } });
  return contact;
}
