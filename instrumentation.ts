// Runs once when the Next.js server starts. Without Redis there is no worker process,
// so the web server runs the broadcast scheduler itself. Not on Vercel: functions don't stay
// running, so Vercel Cron calls /api/cron instead.
// The import stays inside `if (NEXT_RUNTIME === "nodejs")` (Next.js's documented pattern) so the
// bundler drops it from the Edge build; an early `return` instead breaks `next dev --webpack`.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.REDIS_URL || process.env.VERCEL) return;
    const { startScheduler } = await import("./lib/jobs");
    startScheduler();
  }
}
