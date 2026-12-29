// Background jobs, three ways:
// - Worker queue (Docker with REDIS_URL): BullMQ, processed by the separate worker process
//   (retries, survives restarts).
// - Vercel (VERCEL is set): no long-lived processes. Jobs run after the response with Next's
//   after(), within the route's maxDuration. Redis, if set, is only used for live updates and
//   rate limits there. Broadcasts that run out of time are resumed by the cron route.
// - Neither (local dev): jobs run in-process.
import { after } from "next/server";
import { Queue } from "bullmq";
import { hasRedis, redis } from "./redis";

export const QUEUE_NAME = "relay";

export type JobMap = {
  /** workspaceId: set when the webhook came to one workspace's own address; nothing else may be touched. */
  "whatsapp.webhook": { payload: unknown; workspaceId?: string };
  "broadcast.send": { broadcastId: string };
};
export type JobName = keyof JobMap;

/** Running on Vercel's serverless functions. */
export const onVercel = () => !!process.env.VERCEL;
/** Jobs go to the BullMQ worker. */
export const usesWorkerQueue = () => hasRedis() && !onVercel();

const g = globalThis as unknown as { __queue?: Queue };

function queue() {
  if (!g.__queue) g.__queue = new Queue(QUEUE_NAME, { connection: redis() });
  return g.__queue;
}

export async function enqueue<N extends JobName>(name: N, data: JobMap[N], opts: { jobId?: string } = {}) {
  if (usesWorkerQueue()) {
    await queue().add(name, data, {
      jobId: opts.jobId,
      attempts: name === "whatsapp.webhook" ? 5 : 1,
      backoff: { type: "exponential", delay: 3000 },
      removeOnComplete: 2000,
      removeOnFail: 5000,
    });
    return;
  }
  const run = () =>
    import("./jobs")
      .then((m) => m.runJob(name, data))
      .catch((e) => console.error(`Job ${name} failed`, e));
  try {
    // Inside a request: keeps the function alive until the job ends (needed on Vercel).
    after(run);
  } catch {
    // Outside a request (the local scheduler timer).
    setImmediate(run);
  }
}
