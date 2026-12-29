import RazorpaySettings, { TestersCard } from "@/components/admin/RazorpaySettings";
import CopyField from "@/components/CopyField";
import { requireAdminPage } from "@/lib/auth";
import { fmtDateTime } from "@/lib/adminFormat";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/email";
import { accountMode, loadRazorpay, missingParts, type RzMode } from "@/lib/razorpaySettings";

export const metadata = { title: "Billing settings · Admin" };

const EVENTS = ["activated", "charged", "pending", "halted", "paused", "resumed", "cancelled", "completed"].map((e) => `subscription.${e}`);

export default async function Page() {
  await requireAdminPage();
  const [s, subs, received] = await Promise.all([
    loadRazorpay(),
    prisma.account.findMany({ where: { razorpaySubscriptionId: { not: null } }, select: { razorpayMode: true } }),
    prisma.platformSetting.findMany({ where: { key: { in: ["razorpay.webhook.test", "razorpay.webhook.live"] } } }),
  ]);
  const testSubs = subs.filter((a) => accountMode(s, a) === "test").length;
  const production = process.env.NODE_ENV === "production";

  // Secrets stay on the server: the browser only learns whether each one is saved.
  const view = (mode: RzMode) => {
    const c = s[mode];
    const at = received.find((r) => r.key === `razorpay.webhook.${mode}`)?.value;
    return {
      mode,
      active: s.active === mode,
      keyId: c.keyId,
      hasKeySecret: !!c.keySecret,
      hasWebhookSecret: !!c.webhookSecret,
      unreadable: c.unreadable,
      fromEnv: c.fromEnv,
      missing: missingParts(c),
      lastWebhook: at ? fmtDateTime(new Date(at)) : null,
    };
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Billing settings</h1>
          <p className="muted">Razorpay keys for customer subscriptions. Prices are under <a href="/admin/plans">Plans</a>. Try everything in test mode, then switch to live. Secrets are stored encrypted and never shown again.</p>
        </div>
      </div>
      <div className={`adm-health ${s.active === "live" ? "ok" : "warn"}`} style={{ marginBottom: 16 }}>
        <div>
          <b>{s.active === "live" ? "Live mode: customers pay real money" : "Test mode: no real money is taken"}</b>
          <div className="small">
            {s.active === "live"
              ? "Test payments are ignored."
              : production
                ? "Only the testers listed below can check out. Everyone else sees that online payment isn't open yet."
                : "On this development server every account owner can check out with a test card."}
          </div>
        </div>
      </div>
      <div className="grid2 adm-grid" style={{ alignItems: "start" }}>
        <RazorpaySettings view={view("test")} testSubs={testSubs} />
        <RazorpaySettings view={view("live")} testSubs={testSubs} />
        <section className="card stack">
          <div className="card-head"><h2>Webhook</h2></div>
          <p className="muted small" style={{ margin: 0 }}>
            In Razorpay, open Account &amp; Settings → Webhooks and add this address once in Test Mode and once in Live Mode, each with its own secret.
          </p>
          <CopyField label="Webhook URL" value={`${appUrl()}/api/webhooks/razorpay`} />
          {!appUrl().startsWith("https://") && <div className="notice">This site isn&apos;t on a public https:// address yet, so Razorpay can&apos;t reach it.</div>}
          <div className="small">
            Tick these events:
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{EVENTS.map((e) => <li key={e}><code>{e}</code></li>)}</ul>
          </div>
        </section>
        <TestersCard key={s.testers.join()} testers={s.testers} />
      </div>
    </div>
  );
}
