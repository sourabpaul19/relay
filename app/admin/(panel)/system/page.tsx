import { Fragment } from "react";
import fs from "node:fs/promises";
import path from "node:path";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hasRedis, redis } from "@/lib/redis";
import { appUrl } from "@/lib/email";
import { hasKeys, loadRazorpay, missingParts } from "@/lib/razorpaySettings";
import { signupConfig } from "@/lib/embeddedSignup";
import { fmtDateTime } from "@/lib/adminFormat";
import { Icon } from "@/components/Icons";

export const metadata = { title: "System health · Admin" };

type Level = "ok" | "warn" | "bad";
type Check = { group: string; name: string; level: Level; text: string; fix?: string };

const set = (k: string) => !!process.env[k]?.trim();
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, r) => setTimeout(() => r(new Error("timed out")), ms))]);

async function runChecks(): Promise<{ checks: Check[]; dbInfo: { version: string; size: string; ms: number } | null }> {
  const checks: Check[] = [];
  const prod = process.env.NODE_ENV === "production";
  let dbInfo = null;
  try {
    const t = Date.now();
    const [row] = await prisma.$queryRawUnsafe<{ version: string; size: string }[]>(
      "select split_part(version(), ' ', 2) as version, pg_size_pretty(pg_database_size(current_database())) as size"
    );
    const ms = Date.now() - t;
    dbInfo = { version: row.version, size: row.size, ms };
    checks.push({ group: "Services", name: "Database", level: ms > 500 ? "warn" : "ok", text: `PostgreSQL ${row.version} answered in ${ms} ms · ${row.size} used` });
  } catch (e) {
    checks.push({ group: "Services", name: "Database", level: "bad", text: `Can't reach the database: ${(e as Error).message}` });
  }
  const vercel = !!process.env.VERCEL;
  if (hasRedis()) {
    const name = vercel ? "Redis (live updates and rate limits)" : "Redis and background worker queue";
    try {
      const t = Date.now();
      await withTimeout(redis().ping(), 2000);
      checks.push({ group: "Services", name, level: "ok", text: `Answered in ${Date.now() - t} ms` });
    } catch (e) {
      checks.push({ group: "Services", name, level: "bad", text: `Can't reach Redis: ${(e as Error).message}`, fix: vercel ? "Check REDIS_URL (Upstash: the rediss:// address)." : "Check REDIS_URL and that the redis container is running." });
    }
  } else if (vercel) {
    checks.push({
      group: "Services", name: "Redis (live updates and rate limits)", level: "bad",
      text: "REDIS_URL isn't set, so the inbox doesn't update live for other people and sign-in limits aren't shared.",
      fix: "Add an Upstash Redis database and set REDIS_URL to its rediss:// address.",
    });
  } else {
    checks.push({
      group: "Services", name: "Redis and background worker queue", level: prod ? "bad" : "warn",
      text: "REDIS_URL isn't set, so webhooks and broadcasts run inside the web server without retries.",
      fix: "Fine for testing. In production, set REDIS_URL and run the worker container.",
    });
  }
  if (vercel) {
    checks.push(
      set("BLOB_READ_WRITE_TOKEN")
        ? { group: "Services", name: "File storage", level: "ok", text: "Vercel Blob (private). Files upload straight from the browser." }
        : { group: "Services", name: "File storage", level: "bad", text: "No Blob store connected, so photos, voice notes and documents can't be saved.", fix: "Vercel → Storage → create a Blob store and connect it to this project, then redeploy." }
    );
    const cron = process.env.CRON_SECRET || "";
    checks.push(
      cron.length >= 16
        ? { group: "Services", name: "Scheduler (Vercel Cron)", level: "ok", text: "CRON_SECRET is set, so /api/cron can send reminders and scheduled broadcasts.", fix: "On the Hobby plan, GitHub Actions (Scheduler) calls it every 5 minutes; on Pro, Vercel Cron every minute. If reminders stop, check the one you use." }
        : { group: "Services", name: "Scheduler (Vercel Cron)", level: "bad", text: `CRON_SECRET is ${cron ? "too short" : "not set"}, so the scheduler is refused: no reminders or scheduled broadcasts.`, fix: "Set CRON_SECRET to 16+ random characters and redeploy." }
    );
  } else {
    const uploads = path.resolve(process.env.UPLOAD_DIR || "./uploads");
    try {
      await fs.mkdir(uploads, { recursive: true });
      await fs.access(uploads, (await import("node:fs")).constants.W_OK);
      checks.push({ group: "Services", name: "File storage", level: "ok", text: "The uploads folder is writable." });
    } catch {
      checks.push({ group: "Services", name: "File storage", level: "bad", text: "The uploads folder isn't writable, so media can't be saved.", fix: "Check UPLOAD_DIR and the volume permissions." });
    }
  }

  const url = process.env.APP_URL || "";
  checks.push(
    !url && process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? { group: "Security", name: "Public address (APP_URL)", level: "warn", text: `Not set, so links use Vercel's address, ${appUrl()}.`, fix: "Set APP_URL to your own domain once it's added in Vercel." }
      : !url
      ? { group: "Security", name: "Public address (APP_URL)", level: prod ? "bad" : "warn", text: "Not set. Links in emails point to localhost.", fix: "Set APP_URL to your https address." }
      : prod && !url.startsWith("https://")
        ? { group: "Security", name: "Public address (APP_URL)", level: "warn", text: `${url} doesn't use https.` }
        : { group: "Security", name: "Public address (APP_URL)", level: "ok", text: url }
  );
  const secret = process.env.AUTH_SECRET || "";
  checks.push(
    secret.length >= 32
      ? { group: "Security", name: "Session signing key (AUTH_SECRET)", level: "ok", text: "Set, 32+ characters." }
      : { group: "Security", name: "Session signing key (AUTH_SECRET)", level: "bad", text: secret ? "Too short." : "Not set.", fix: "Use 32+ random characters, e.g. openssl rand -hex 32." }
  );
  checks.push(
    set("ENCRYPTION_KEY")
      ? { group: "Security", name: "Token encryption key (ENCRYPTION_KEY)", level: "ok", text: "Set. WhatsApp access tokens are stored encrypted." }
      : set("AUTH_SECRET")
        ? {
            group: "Security",
            name: "Token encryption key (ENCRYPTION_KEY)",
            level: prod ? "warn" : "ok",
            text: "Not set, so WhatsApp access tokens are encrypted with AUTH_SECRET instead. That works, but changing AUTH_SECRET later would disconnect every WhatsApp number and lose saved Razorpay keys.",
            fix: prod ? "Optional: set a separate ENCRYPTION_KEY before the first customer connects WhatsApp. Don't change it once numbers are connected." : undefined,
          }
        : { group: "Security", name: "Token encryption key (ENCRYPTION_KEY)", level: "bad", text: "Neither ENCRYPTION_KEY nor AUTH_SECRET is set, so WhatsApp tokens use a built-in development key.", fix: "Set ENCRYPTION_KEY (32+ characters)." }
  );

  checks.push(
    set("SMTP_URL")
      ? { group: "Integrations", name: "Email (SMTP)", level: "ok", text: `Sending from ${process.env.EMAIL_FROM || "the default address"}.` }
      : { group: "Integrations", name: "Email (SMTP)", level: prod ? "bad" : "warn", text: "Not set. Emails (invites, password links, reminders) are only printed in the server log.", fix: "Set SMTP_URL and EMAIL_FROM." }
  );
  try {
    const rz = await loadRazorpay();
    const cfg = rz[rz.active];
    const missing = missingParts(cfg);
    const name = `Razorpay billing (${rz.active} mode)`;
    const fix = "Open Billing settings in this console.";
    checks.push(
      cfg.unreadable
        ? { group: "Integrations", name, level: "bad", text: "The saved keys can't be read, because the server's encryption key was changed.", fix: "Enter them again in Billing settings." }
        : !hasKeys(cfg)
          ? { group: "Integrations", name, level: "warn", text: "API keys not set. Customers can't subscribe; use Grant paid days for manual payments.", fix }
          : missing.length
            ? { group: "Integrations", name, level: "warn", text: `Still missing: ${missing.join(", ")}.`, fix }
            : prod && rz.active === "test"
              ? { group: "Integrations", name, level: "warn", text: "Set up, but in test mode: only the testers you listed can pay, and no real money is taken.", fix }
              : { group: "Integrations", name, level: "ok", text: "Keys, webhook secret and all 3 plans are set.", fix: `Webhook URL: ${appUrl()}/api/webhooks/razorpay` }
    );
  } catch {
    checks.push({ group: "Integrations", name: "Razorpay billing", level: "bad", text: "Couldn't read the billing settings from the database." });
  }
  checks.push(
    set("WHATSAPP_VERIFY_TOKEN") && set("WHATSAPP_APP_SECRET")
      ? { group: "Integrations", name: "WhatsApp webhook (your Meta app)", level: "ok", text: `Verify token and app secret set · Graph API ${process.env.GRAPH_API_VERSION || "default version"}.`, fix: `Callback URL: ${appUrl()}/api/webhooks/whatsapp` }
      : { group: "Integrations", name: "WhatsApp webhook (your Meta app)", level: "warn", text: "WHATSAPP_VERIFY_TOKEN or WHATSAPP_APP_SECRET isn't set. Only customers who set up their own Meta app in Settings receive messages.", fix: `Callback URL: ${appUrl()}/api/webhooks/whatsapp` }
  );
  checks.push(
    signupConfig()
      ? { group: "Integrations", name: "WhatsApp Embedded Signup", level: "ok", text: "On. Customers connect their own number with the Connect with Facebook button in Settings." }
      : {
          group: "Integrations",
          name: "WhatsApp Embedded Signup",
          level: "warn",
          text: "Off. Customers have to paste IDs and a token by hand, and you register their numbers for them.",
          fix: "Set META_APP_ID, WHATSAPP_SIGNUP_CONFIG_ID and WHATSAPP_APP_SECRET. Needs Meta Tech Provider status.",
        }
  );
  return { checks, dbInfo };
}

const DAY = 86400_000;

export default async function System() {
  await requireAdminPage();
  const now = new Date();
  const [{ checks }, counts, failed24, failedWs] = await Promise.all([
    runChecks(),
    Promise.all([
      prisma.account.count(), prisma.workspace.count(), prisma.user.count({ where: { isSuperAdmin: false } }), prisma.contact.count(),
      prisma.message.count(), prisma.media.count(), prisma.broadcast.count(), prisma.automation.count({ where: { enabled: true } }),
    ]),
    prisma.message.count({ where: { status: "failed", createdAt: { gte: new Date(now.getTime() - DAY) } } }),
    prisma.message.groupBy({ by: ["workspaceId"], where: { status: "failed", createdAt: { gte: new Date(now.getTime() - DAY) } }, _count: { _all: true }, orderBy: { _count: { workspaceId: "desc" } }, take: 5 }),
  ]);
  const wsNames = await prisma.workspace.findMany({ where: { id: { in: failedWs.map((f) => f.workspaceId) } }, select: { id: true, name: true, accountId: true } });
  const bad = checks.filter((c) => c.level === "bad").length;
  const warn = checks.filter((c) => c.level === "warn").length;
  const mem = process.memoryUsage();
  const up = process.uptime();
  const groups = [...new Set(checks.map((c) => c.group))];
  const labels = ["Accounts", "Workspaces", "Customer users", "Contacts", "Messages", "Media files", "Broadcasts", "Automations on"];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>System health</h1>
          <p className="muted">Checked just now, {fmtDateTime(now)}. Secret values are never shown, only whether they are set.</p>
        </div>
      </div>
      <div className={`adm-health ${bad ? "bad" : warn ? "warn" : "ok"}`}>
        {bad ? Icon.alert : Icon.check}
        <div>
          <b>{bad ? `${bad} problem${bad === 1 ? " needs" : "s need"} fixing` : warn ? `Running, with ${warn} thing${warn === 1 ? "" : "s"} to set up` : "All systems working"}</b>
          <div className="small">{process.env.NODE_ENV === "production" ? "Production" : "Development"} · Node {process.version} · up {up > 86400 ? `${Math.floor(up / 86400)} days` : up > 3600 ? `${Math.floor(up / 3600)} hours` : `${Math.max(1, Math.floor(up / 60))} minutes`} · memory {Math.round(mem.rss / 1048576)} MB</div>
        </div>
      </div>

      <div className="adm-detail">
        <div className="adm-detail-main">
          {groups.map((g) => (
            <section key={g} className="card">
              <div className="card-head"><h2>{g}</h2></div>
              <ul className="adm-checks">
                {checks.filter((c) => c.group === g).map((c) => (
                  <li key={c.name}>
                    <span className={`adm-dot ${c.level}`} aria-label={c.level === "ok" ? "Working" : c.level === "warn" ? "Needs attention" : "Problem"} />
                    <div style={{ minWidth: 0 }}>
                      <b>{c.name}</b>
                      <div className="muted small">{c.text}</div>
                      {c.fix && <div className="faint small">{c.fix}</div>}
                    </div>
                    <span className={`badge ${c.level === "ok" ? "green" : c.level === "warn" ? "amber" : "red"}`}>{c.level === "ok" ? "OK" : c.level === "warn" ? "Check" : "Problem"}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <aside className="adm-detail-side">
          <section className="card">
            <div className="card-head"><h2>Data</h2></div>
            <dl className="adm-kv adm-kv-num">
              {labels.map((l, i) => (<Fragment key={l}><dt>{l}</dt><dd>{counts[i].toLocaleString("en-IN")}</dd></Fragment>))}
            </dl>
          </section>
          <section className="card">
            <div className="card-head"><h2>Failed messages, last 24 hours</h2><span className={`badge ${failed24 ? "amber" : "green"}`}>{failed24}</span></div>
            {failedWs.length ? (
              <ul className="adm-list">
                {failedWs.map((f) => {
                  const w = wsNames.find((x) => x.id === f.workspaceId);
                  return (
                    <li key={f.workspaceId}>
                      {w ? <a href={`/admin/accounts/${w.accountId}`}>{w.name}</a> : f.workspaceId}
                      <span className="faint small adm-when">{f._count._all} failed</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small" style={{ margin: 0 }}>No failed WhatsApp messages.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
