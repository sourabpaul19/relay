// Job handlers, shared by the BullMQ worker and the in-process fallback.
import { retryCancellations } from "./billing";
import { clearCache } from "./cache";
import { prisma } from "./db";
import { publish } from "./events";
import { MEDIA_HEADERS, personalize, sendTemplate } from "./messaging";
import { accountAccess } from "./plans";
import { tagWhere } from "./util";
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
 * resumes it; contacts that already got it are skipped. Returns what happened.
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

async function sendBroadcast(id: string, deadline: number) {

  const b = await prisma.broadcast.findUniqueOrThrow({
    where: { id },
    include: { template: true, headerMedia: true, workspace: { include: { account: true } } },
  });
  const ws = b.workspace;
  if (!accountAccess(ws.account).active) {
    await prisma.broadcast.update({ where: { id }, data: { status: "failed", lockedUntil: null } });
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
  const contacts = await prisma.contact.findMany({
    where: { workspaceId: ws.id, optedOut: false, ...(b.tag ? tagWhere(b.tag) : {}) },
    orderBy: { createdAt: "asc" },
  });
  // Resume-safe: skip contacts that already got this broadcast.
  const done = new Set(
    (await prisma.message.findMany({ where: { broadcastId: id }, select: { contactId: true } })).map((m) => m.contactId)
  );
  const todo = contacts.filter((c) => !done.has(c.id));
  let processed = done.size;
  await prisma.broadcast.update({ where: { id }, data: { total: contacts.length, processed } });
  await clearCache(ws.id, "stats"); // each send below clears it again

  for (let i = 0; i < todo.length; i += BATCH) {
    const current = await prisma.broadcast.findUnique({ where: { id }, select: { status: true } });
    if (current?.status === "cancelled") return "cancelled" as const;
    if (Date.now() > deadline) {
      await prisma.broadcast.update({ where: { id }, data: { processed, lockedUntil: null } });
      publish({ workspaceId: ws.id, type: "broadcast" });
      return "paused" as const;
    }
    const chunk = todo.slice(i, i + BATCH);
    await Promise.all(
      chunk.map((c) =>
        sendTemplate(ws, c, b.template, variables.map((v) => personalize(v, c, ws)), {
          broadcastId: id,
          headerMedia,
        }).catch((e) => console.error("Broadcast send failed", c.id, e instanceof Error ? e.message : e))
      )
    );
    processed += chunk.length;
    await prisma.broadcast.update({ where: { id }, data: { processed, lockedUntil: lease() } });
    publish({ workspaceId: ws.id, type: "broadcast" });
    if (i + BATCH < todo.length) await sleep(BATCH_PAUSE_MS);
  }
  await prisma.broadcast.update({ where: { id }, data: { status: "sent", sentAt: new Date(), processed, lockedUntil: null } });
  await clearCache(ws.id, "stats");
  publish({ workspaceId: ws.id, type: "broadcast" });
  return "sent" as const;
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
