// Job handlers, shared by the BullMQ worker and the in-process fallback.
import { retryCancellations } from "./billing";
import { clearCache } from "./cache";
import { prisma } from "./db";
import { publish } from "./events";
import { MEDIA_HEADERS, personalize, sendTemplate } from "./messaging";
import { accountAccess } from "./plans";
import { audienceWhere, savedAudience } from "./audience";
import { RETRY_FOR_MS } from "./broadcastResults";
import { HttpError } from "./errors";
import type { Broadcast, Contact } from "./generated/prisma/client";
import { isTemporaryWaError, MAX_ATTEMPTS } from "./waErrors";
import { processWhatsAppPayload, type WaPayload } from "./webhook";
import type { JobMap, JobName } from "./queue";
import { enqueue, onVercel } from "./queue";
import * as wa from "./whatsapp";
import { loadFile } from "./storage";
import { sendDueReminders } from "./activity";
import { sendMorningDigests } from "./reminderEmails";
import { sendDueAppointmentReminders } from "./appointments";

/** How long one run may spend on a job before handing over (Vercel functions have a time limit). */
export const jobBudgetMs = () =>
  Number(process.env.JOB_TIME_BUDGET_MS) || (onVercel() ? 240_000 : Number.POSITIVE_INFINITY);

export async function runJob<N extends JobName>(name: N, data: JobMap[N]) {
  switch (name) {
    case "whatsapp.webhook": {
      const { payload, workspaceId } = data as JobMap["whatsapp.webhook"];
      return processWhatsAppPayload(payload as WaPayload, workspaceId);
    }
    case "broadcast.send":
      return processBroadcast((data as JobMap["broadcast.send"]).broadcastId, { deadline: Date.now() + jobBudgetMs() });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BATCH = 10;
const BATCH_PAUSE_MS = 250; // ~40 messages/second, under Meta's default 80 mps

/** A run holds a broadcast for this long, renewed after every batch. */
export const LEASE_MS = 2 * 60_000;
const lease = () => new Date(Date.now() + LEASE_MS);

/**
 * Sends a broadcast. Only one run at a time: the run takes a lease and renews it per batch.
 * Stops at `deadline` (leaving the broadcast "sending", lease released) so a later run
 * resumes it; nobody gets it twice. Returns what happened.
 */
export async function processBroadcast(
  id: string,
  { deadline = Number.POSITIVE_INFINITY }: { deadline?: number } = {}
): Promise<"sent" | "paused" | "busy" | "cancelled" | "failed"> {
  const claimed = await prisma.broadcast.updateMany({
    where: {
      id,
      status: { in: ["queued", "sending"] },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }],
    },
    data: { status: "sending", lockedUntil: lease() },
  });
  if (!claimed.count) return "busy";
  try {
    return await sendBroadcast(id, deadline);
  } catch (e) {
    // Let the scheduler pick it up again rather than waiting for the lease to run out.
    await prisma.broadcast.updateMany({ where: { id, status: "sending" }, data: { lockedUntil: null } }).catch(() => {});
    throw e;
  }
}

/** Fixes who gets it: one row per person. Safe to repeat if a run stops halfway. */
async function prepareRecipients(b: Broadcast) {
  const contacts = await prisma.contact.findMany({ where: audienceWhere(b.workspaceId, savedAudience(b)), select: { id: true } });
  for (let i = 0; i < contacts.length; i += 5000) {
    await prisma.broadcastRecipient.createMany({
      data: contacts.slice(i, i + 5000).map((c) => ({ broadcastId: b.id, contactId: c.id })),
      skipDuplicates: true,
    });
  }
  const total = await prisma.broadcastRecipient.count({ where: { broadcastId: b.id } });
  await prisma.broadcast.update({ where: { id: b.id }, data: { total, preparedAt: new Date() } });
}

/** Waits before the 2nd, 3rd and 4th try. */
const RETRY_WAIT_MS = [10_000, 30_000, 90_000];

type Recipient = { contactId: string; status: string; attempts: number; retryAt: Date | null; contact: Contact };

/** `send` puts the message in the chat and sends it; it gets the failed message's id when this is another try. */
async function sendToRecipient(
  broadcastId: string,
  r: Recipient,
  earlier: { id: string; status: string } | undefined,
  send: (c: Contact, resendId?: string) => Promise<{ status: string; error: string | null }>
) {
  const key = { broadcastId, contactId: r.contactId };
  const finish = (data: { status: string; retryAt?: Date | null; error?: string | null }) =>
    // Unless a delivery failure has just asked for another try.
    prisma.broadcastRecipient.updateMany({ where: { ...key, status: r.status, retryAt: r.retryAt }, data });

  if (r.contact.optedOut) return finish({ status: "skipped", retryAt: null });
  // Already sent, or a run stopped in the middle of it: never risk a second copy.
  if (earlier && (r.status === "pending" || earlier.status !== "failed")) return finish({ status: "done", retryAt: null });

  let msg;
  try {
    msg = await send(r.contact, earlier?.id);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e; // our own trouble: a later run carries on
    return finish({ status: "failed", retryAt: null, error: e.message });
  }
  const again = msg.status === "failed" && isTemporaryWaError(msg.error) && r.attempts + 1 < MAX_ATTEMPTS;
  return finish(
    again
      ? { status: "retry", retryAt: new Date(Date.now() + (RETRY_WAIT_MS[r.attempts] ?? 90_000)) }
      : { status: "done", retryAt: null }
  );
}

async function sendBroadcast(id: string, deadline: number) {
  const b = await prisma.broadcast.findUniqueOrThrow({
    where: { id },
    include: { template: true, headerMedia: true, workspace: { include: { account: true } } },
  });
  const ws = b.workspace;
  if (!accountAccess(ws.account).active) {
    // One that was sent before and is only trying failures again stays "sent".
    await prisma.broadcastRecipient.updateMany({ where: { broadcastId: id, status: "retry" }, data: { status: "done", retryAt: null } });
    await prisma.broadcast.update({ where: { id }, data: { status: b.sentAt ? "sent" : "failed", lockedUntil: null } });
    await clearCache(ws.id, "stats");
    return "failed" as const;
  }

  // Upload a media header once and reuse it for every recipient.
  let headerMedia = b.headerMedia;
  if (headerMedia && MEDIA_HEADERS.includes(b.template.headerType) && wa.isLive(ws) && !headerMedia.waMediaId) {
    const waId = await wa.uploadMedia(ws, await loadFile(headerMedia.storageKey), headerMedia.mimeType, headerMedia.fileName);
    headerMedia = await prisma.media.update({ where: { id: headerMedia.id }, data: { waMediaId: waId } });
  }

  const variables: string[] = JSON.parse(b.variables || "[]");
  if (!b.preparedAt) await prepareRecipients(b);
  await clearCache(ws.id, "stats"); // each send below clears it again

  const left = { broadcastId: id, status: { in: ["pending", "retry"] } };
  const countProcessed = async () =>
    (await prisma.broadcastRecipient.count({ where: { broadcastId: id } })) - (await prisma.broadcastRecipient.count({ where: left }));

  for (;;) {
    const current = await prisma.broadcast.findUnique({ where: { id }, select: { status: true } });
    if (current?.status !== "sending") return "cancelled" as const;
    if (Date.now() > deadline) {
      await prisma.broadcast.update({ where: { id }, data: { processed: await countProcessed(), lockedUntil: null } });
      publish({ workspaceId: ws.id, type: "broadcast" });
      return "paused" as const;
    }

    // Contacts are read fresh for every batch, so someone who replied STOP a moment ago is left out.
    const batch = await prisma.broadcastRecipient.findMany({
      where: { broadcastId: id, OR: [{ status: "pending" }, { status: "retry", retryAt: { lte: new Date() } }] },
      orderBy: [{ status: "asc" }, { contactId: "asc" }], // first tries before second ones
      take: BATCH,
      include: { contact: true },
    });
    if (!batch.length) {
      const next = await prisma.broadcastRecipient.findFirst({ where: { broadcastId: id, status: "retry" }, orderBy: { retryAt: "asc" }, select: { retryAt: true } });
      if (!next) break;
      const wait = (next.retryAt?.getTime() ?? 0) - Date.now();
      await prisma.broadcast.update({ where: { id }, data: { lockedUntil: lease() } });
      await sleep(Math.min(Math.max(wait, 100), 3000)); // short naps, to notice a cancel
      continue;
    }

    const contactIds = batch.map((r) => r.contactId);
    const messages = await prisma.message.findMany({
      where: { broadcastId: id, contactId: { in: contactIds } },
      orderBy: { createdAt: "asc" },
      select: { id: true, contactId: true, status: true },
    });
    const earlier = new Map(messages.map((m) => [m.contactId, m]));
    await prisma.broadcastRecipient.updateMany({ where: { broadcastId: id, contactId: { in: contactIds } }, data: { attempts: { increment: 1 } } });
    const results = await Promise.allSettled(
      batch.map((r) =>
        sendToRecipient(id, r, earlier.get(r.contactId), (c, resendId) =>
          sendTemplate(ws, c, b.template, variables.map((v) => personalize(v, c, ws)), { broadcastId: id, headerMedia, resendId })
        )
      )
    );
    const broken = results.find((r) => r.status === "rejected");
    if (broken) throw broken.reason;
    await prisma.broadcast.update({ where: { id }, data: { processed: await countProcessed(), lockedUntil: lease() } });
    publish({ workspaceId: ws.id, type: "broadcast" });
    await sleep(BATCH_PAUSE_MS);
  }
  const finished = await prisma.broadcast.updateMany({
    where: { id, status: "sending" },
    data: { status: "sent", sentAt: b.sentAt ?? new Date(), processed: await countProcessed(), lockedUntil: null },
  });
  await clearCache(ws.id, "stats");
  publish({ workspaceId: ws.id, type: "broadcast" });
  return finished.count ? ("sent" as const) : ("cancelled" as const);
}

/**
 * Queues due broadcasts, resumes stopped ones and sends reminders. Runs every 30s in the worker
 * (or the local web process); on Vercel the /api/cron route calls it (every 1–5 minutes).
 */
export async function runScheduler() {
  await sendDueReminders().catch((e) => console.error("Reminder error", e));
  await sendMorningDigests().catch((e) => console.error("Morning summary error", e));
  await sendDueAppointmentReminders().catch((e) => console.error("Appointment reminder error", e));
  await retryCancellations().catch((e) => console.error("Subscription cancel error", e));
  const due = await prisma.broadcast.findMany({
    where: { status: "scheduled", scheduledAt: { lte: new Date() } },
    select: { id: true, workspaceId: true },
    take: 50,
  });
  for (const { id, workspaceId } of due) {
    const ok = await prisma.broadcast.updateMany({ where: { id, status: "scheduled" }, data: { status: "queued" } });
    if (!ok.count) continue;
    await clearCache(workspaceId, "stats");
    await enqueue("broadcast.send", { broadcastId: id }, { jobId: `broadcast-${id}` });
  }
  // Messages that failed later for a temporary reason (lib/messaging.ts): reopen their broadcast,
  // which is picked up just below.
  const now = new Date();
  await prisma.broadcast.updateMany({
    where: {
      status: "sent",
      recipients: { some: { status: "retry", retryAt: { lte: now, gt: new Date(now.getTime() - RETRY_FOR_MS) } } },
    },
    data: { status: "queued", lockedUntil: null },
  });
  // Broadcasts a run left unfinished (time limit, crash): nobody holds them, so carry on.
  // A minute's grace stops this racing a run that was only just queued.
  const stalled = await prisma.broadcast.findMany({
    where: {
      status: { in: ["queued", "sending"] },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }],
      createdAt: { lt: new Date(Date.now() - 60_000) },
    },
    select: { id: true },
    take: 20,
  });
  for (const { id } of stalled) {
    await enqueue("broadcast.send", { broadcastId: id }, { jobId: `broadcast-${id}-${Date.now()}` });
  }
}

export function startScheduler() {
  const g = globalThis as unknown as { __scheduler?: NodeJS.Timeout };
  if (g.__scheduler) return;
  const tick = () => runScheduler().catch((e) => console.error("Scheduler error", e));
  g.__scheduler = setInterval(tick, 30_000);
  tick();
}
