// Vercel build: checks the settings Relay can't start without, applies database migrations,
// then builds. A missing setting stops the build with a plain explanation of what to add.
import { spawnSync } from "node:child_process";

const env = process.env;
const missing = [];
if (!env.DATABASE_URL && !env.POSTGRES_URL) {
  missing.push("DATABASE_URL: no database. In Vercel, open Storage, create a Neon Postgres database and connect it to this project.");
}
if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) {
  missing.push("AUTH_SECRET: 32+ random characters (Settings → Environment Variables). It signs everyone's sign-in.");
}
const warnings = [];
if (!env.BLOB_READ_WRITE_TOKEN) warnings.push("BLOB_READ_WRITE_TOKEN: no Blob store, so photos, voice notes and documents can't be saved. Storage → create a Blob store.");
if (!env.CRON_SECRET || env.CRON_SECRET.length < 16) warnings.push("CRON_SECRET: 16+ random characters, or reminders and scheduled broadcasts won't run.");
if (!env.REDIS_URL) warnings.push("REDIS_URL: no Redis, so the inbox won't update live for other people. Add Upstash Redis.");
if (!env.ENCRYPTION_KEY) warnings.push("ENCRYPTION_KEY: not set, so WhatsApp tokens are encrypted with AUTH_SECRET. Set it before customers connect WhatsApp.");

for (const w of warnings) console.warn(`⚠ Relay setting missing: ${w}`);
if (missing.length) {
  console.error("\n✖ Relay can't be built yet. Add these in Vercel, then redeploy:\n");
  for (const m of missing) console.error(`  • ${m}`);
  console.error("\nStep-by-step: VERCEL.md in the repository.\n");
  process.exit(1);
}

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run("npx", ["prisma", "migrate", "deploy"]);
run("npx", ["next", "build"]);
