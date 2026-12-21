// Scheduler entry point for hosts without a long-running process (Vercel).
// Callers send "Authorization: Bearer $CRON_SECRET": GitHub Actions every 5 minutes
// (.github/workflows/scheduler.yml, for Vercel's Hobby plan), Vercel Cron (vercel.json: daily on
// Hobby, every minute on Pro), or any outside scheduler. It queues due broadcasts, resumes stopped
// ones and sends follow-up, appointment and morning-summary reminders.
import { timingSafeEqual } from "node:crypto";
import { runScheduler } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function run(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  const started = Date.now();
  await runScheduler();
  return Response.json({ ok: true, ms: Date.now() - started });
}

export const GET = run;
export const POST = run;
