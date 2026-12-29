import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { loadPlans, planIn } from "@/lib/planStore";
import { paidPrices } from "@/lib/razorpayPlans";
import { actionLabel } from "@/lib/admin";
import { ago, displayStatus, fmtDate, inr, PAYMENT_TONE, STATUS_LABEL, STATUS_TONE } from "@/lib/adminFormat";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Overview · Admin" };

const DAY = 86400_000;

export default async function Overview() {
  const { user } = await requireAdminPage();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [groups, signups30, signupsPrev, monthPay, activeUsers, totalUsers, workspaces, connected, msgs24, pastDue, ending, expired, suspended, recent, payments, events] =
    await Promise.all([
      prisma.account.groupBy({ by: ["status", "plan", "razorpayMode", "razorpayPlanId"], _count: { _all: true } }),
      prisma.account.count({ where: { createdAt: { gte: new Date(now.getTime() - 30 * DAY) } } }),
      prisma.account.count({ where: { createdAt: { gte: new Date(now.getTime() - 60 * DAY), lt: new Date(now.getTime() - 30 * DAY) } } }),
      prisma.payment.aggregate({ where: { status: "captured", mode: "live", createdAt: { gte: monthStart } }, _sum: { amount: true }, _count: true }),
      prisma.user.count({ where: { isSuperAdmin: false, lastLoginAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
      prisma.user.count({ where: { isSuperAdmin: false } }),
      prisma.workspace.count(),
      prisma.workspace.count({ where: { waPhoneNumberId: { not: null } } }),
      prisma.message.count({ where: { createdAt: { gte: new Date(now.getTime() - DAY) } } }),
      prisma.account.findMany({ where: { status: "past_due" }, take: 6, orderBy: { currentPeriodEnd: "asc" }, select: { id: true, name: true, currentPeriodEnd: true } }),
      prisma.account.findMany({
        where: { status: "trialing", trialEndsAt: { gte: now, lte: new Date(now.getTime() + 3 * DAY) } },
        take: 6,
        orderBy: { trialEndsAt: "asc" },
        select: { id: true, name: true, trialEndsAt: true },
      }),
      prisma.account.findMany({
        where: { status: "trialing", trialEndsAt: { lt: now, gte: new Date(now.getTime() - 14 * DAY) } },
        take: 6,
        orderBy: { trialEndsAt: "desc" },
        select: { id: true, name: true, trialEndsAt: true },
      }),
      prisma.account.findMany({ where: { status: "suspended" }, take: 6, orderBy: { createdAt: "desc" }, select: { id: true, name: true, createdAt: true } }),
      prisma.account.findMany({
        take: 7,
        orderBy: { createdAt: "desc" },
        select: { id: true, name: true, plan: true, status: true, trialEndsAt: true, createdAt: true, owner: { select: { email: true } } },
      }),
      prisma.payment.findMany({ where: { mode: "live" }, take: 7, orderBy: { createdAt: "desc" }, include: { account: { select: { id: true, name: true } } } }),
      prisma.adminEvent.findMany({ take: 8, orderBy: { createdAt: "desc" }, where: { action: { not: "admin.signed_in" } } }),
    ]);

  const count = (s: string) => groups.filter((g) => g.status === s).reduce((a, g) => a + g._count._all, 0);
  // Test-mode subscriptions bring in no money, so they aren't counted as paying.
  const real = groups.filter((g) => (g.status === "active" || g.status === "past_due") && g.razorpayMode !== "test");
  const [plans, prices] = await Promise.all([loadPlans(), paidPrices()]);
  // Subscribers keep the price they signed up at.
  const mrr = real.reduce((a, g) => a + (prices[g.razorpayPlanId ?? ""] ?? planIn(plans, g.plan).price) * g._count._all, 0);
  const paying = real.reduce((a, g) => a + g._count._all, 0);
  const trend = signups30 - signupsPrev;
  const hour = Number(now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const tiles: [string, string, React.ReactNode][] = [
    ["Monthly recurring revenue", inr(mrr), `${inr(mrr * 12)} a year at this rate`],
    ["Paying accounts", String(paying), pastDue.length ? <span className="bad">{count("past_due")} with a failed payment</span> : `${paying ? inr(mrr / paying) : "₹0"} average a month`],
    ["Collected this month", inr((monthPay._sum.amount ?? 0) / 100), `${monthPay._count} payment${monthPay._count === 1 ? "" : "s"} through Razorpay`],
    ["On free trial", String(count("trialing")), `${ending.length} ending in the next 3 days`],
    ["Sign-ups, last 30 days", String(signups30), <span className={trend > 0 ? "good" : trend < 0 ? "bad" : ""}>{trend >= 0 ? "▲" : "▼"} {Math.abs(trend)} vs the 30 days before</span>],
    ["Active users, last 7 days", String(activeUsers), `of ${totalUsers} customer logins`],
    ["WhatsApp numbers connected", String(connected), `of ${workspaces} workspaces`],
    ["Messages, last 24 hours", msgs24.toLocaleString("en-IN"), "sent and received, all accounts"],
  ];

  const attention: { title: string; tone: string; items: { id: string; name: string; note: string }[] }[] = [
    { title: "Payment failed", tone: "amber", items: pastDue.map((a) => ({ id: a.id, name: a.name, note: "Razorpay is retrying" })) },
    { title: "Trial ends within 3 days", tone: "blue", items: ending.map((a) => ({ id: a.id, name: a.name, note: `ends ${ago(a.trialEndsAt)}` })) },
    { title: "Trial ended without paying", tone: "", items: expired.map((a) => ({ id: a.id, name: a.name, note: `ended ${ago(a.trialEndsAt)}` })) },
    { title: "Suspended", tone: "red", items: suspended.map((a) => ({ id: a.id, name: a.name, note: "can't send messages" })) },
  ].filter((g) => g.items.length);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{greet}, {user.name}</h1>
          <p className="muted">How the business is doing across every customer account, as of {fmtDate(now)}.</p>
        </div>
        <span className="spacer" />
        <Link className="btn" href="/admin/accounts">{Icon.building} All accounts</Link>
        <Link className="btn btn-primary" href="/admin/reports">{Icon.reports} Reports</Link>
      </div>

      <div className="tiles">
        {tiles.map(([l, v, sub]) => (
          <div key={l} className="card tile">
            <div className="tile-label">{l}</div>
            <div className="tile-value">{v}</div>
            <div className="tile-delta">{sub}</div>
          </div>
        ))}
      </div>

      <div className="grid2 adm-grid">
        <section className="card">
          <div className="card-head">
            <h2>Needs attention</h2>
            <span className="spacer" />
            <Link className="small" href="/admin/accounts?status=past_due">Failed payments →</Link>
          </div>
          {!attention.length ? (
            <div className="adm-allclear">{Icon.check} All clear. No failed payments, ending trials or suspended accounts.</div>
          ) : (
            <div className="stack">
              {attention.map((g) => (
                <div key={g.title}>
                  <div className="adm-subhead"><span className={`badge ${g.tone}`}>{g.items.length}</span> {g.title}</div>
                  <ul className="adm-list">
                    {g.items.map((a) => (
                      <li key={a.id}>
                        <Link href={`/admin/accounts/${a.id}`}>{a.name}</Link>
                        <span className="faint small">{a.note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Newest accounts</h2>
            <span className="spacer" />
            <Link className="small" href="/admin/accounts">View all →</Link>
          </div>
          <ul className="adm-list">
            {recent.map((a) => {
              const st = displayStatus(a);
              return (
                <li key={a.id}>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/admin/accounts/${a.id}`}>{a.name}</Link>
                    <div className="faint small adm-ellipsis">{a.owner.email}</div>
                  </span>
                  <span className={`badge ${STATUS_TONE[st] ?? ""}`}>{STATUS_LABEL[st] ?? st}</span>
                  <span className="faint small adm-when">{ago(a.createdAt)}</span>
                </li>
              );
            })}
            {!recent.length && <li className="muted">No accounts yet.</li>}
          </ul>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Latest payments</h2>
            <span className="spacer" />
            <Link className="small" href="/admin/payments">View all →</Link>
          </div>
          <ul className="adm-list">
            {payments.map((p) => (
              <li key={p.id}>
                <span style={{ minWidth: 0 }}>
                  <Link href={`/admin/accounts/${p.account.id}`}>{p.account.name}</Link>
                  <div className="faint small">{p.plan ? planIn(plans, p.plan).name : "–"} · {fmtDate(p.createdAt)}</div>
                </span>
                <span className={`badge ${PAYMENT_TONE[p.status] ?? ""}`}>{p.status}</span>
                <b className="adm-when">{inr(p.amount / 100)}</b>
              </li>
            ))}
            {!payments.length && <li className="muted">No payments yet. They appear here as customers pay through Razorpay.</li>}
          </ul>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Recent admin activity</h2>
            <span className="spacer" />
            <Link className="small" href="/admin/activity">Full log →</Link>
          </div>
          <ul className="adm-list">
            {events.map((e) => (
              <li key={e.id}>
                <span style={{ minWidth: 0 }}>
                  <b>{e.adminName}</b> {actionLabel(e.action).toLowerCase()}
                  {e.targetLabel && (
                    <>
                      {" · "}
                      {e.targetType === "account" && e.targetId ? <Link href={`/admin/accounts/${e.targetId}`}>{e.targetLabel}</Link> : e.targetLabel}
                    </>
                  )}
                  {e.detail && <div className="faint small adm-ellipsis">{e.detail}</div>}
                </span>
                <span className="faint small adm-when">{ago(e.createdAt)}</span>
              </li>
            ))}
            {!events.length && <li className="muted">Nothing yet. Changes you make to accounts and logins are recorded here.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
