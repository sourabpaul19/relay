// Background worker: processes the BullMQ queue (webhooks, broadcasts) and runs the scheduler.
// Start with `npm run worker`. Requires REDIS_URL.
import { Worker } from "bullmq";
import { QUEUE_NAME } from "../lib/queue";
import { newRedis } from "../lib/redis";
import { runJob, startScheduler } from "../lib/jobs";
import { prisma } from "../lib/db";

if (!process.env.REDIS_URL) {
  console.error("REDIS_URL is not set. Without Redis the web app runs jobs in-process; no worker needed.");
  process.exit(1);
}

const worker = new Worker(
  QUEUE_NAME,
  async (job) => {
    await runJob(job.name as Parameters<typeof runJob>[0], job.data);
  },
  { connection: newRedis(), concurrency: Number(process.env.WORKER_CONCURRENCY || 5) }
);

worker.on("failed", (job, err) => console.error(`[worker] ${job?.name} ${job?.id} failed:`, err.message));
worker.on("ready", () => console.log("[worker] ready"));

startScheduler();

async function shutdown() {
  console.log("[worker] shutting down…");
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
