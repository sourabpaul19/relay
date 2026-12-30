import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { accountAccess, rupees, TRIAL } from "@/lib/plans";
import { loadPlans, planIn } from "@/lib/planStore";
import { planOfRazorpay } from "@/lib/razorpayPlans";
import { usage } from "@/lib/limits";
import { actionLabel } from "@/lib/admin";
import { ago, displayStatus, fmtDate, fmtDateTime, inr, PAYMENT_TONE, STATUS_LABEL, STATUS_TONE } from "@/lib/adminFormat";
import { fmtPhone } from "@/lib/util";
import { AccountActions, MemberActions, NotesPanel } from "@/components/admin/AccountDetail";
import { Icon } from "@/components/Icons";

const DAY = 86400_000;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const a = await prisma.account.findUnique({ where: { id: (await params).id }, select: { name: true } });
  return { title: `${a?.name ?? "Account"} · Admin` };
}

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const { id } = await params;
  const a = await prisma.account.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, name: true, email: true, lastLoginAt: true } },
      workspaces: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true, name: true, createdAt: true, timezone: true, waPhoneNumberId: true, waDisplayNumber: true,
          _count: { select: { contacts: true, memberships: true, broadcasts: true, automations: true } },
        },
      },
      payments: { orderBy: { createdAt: "desc" }, take: 50 },
      notes: { orderBy: { createdAt: "desc" } },
      auditLogs: { orderBy: { createdAt: "desc" }, take: 40 },
    },
  });
  if (!a) notFound();
  const wsIds = a.workspaces.map((w) => w.id);
  const since = new Date(Date.now() - 30 * DAY);
  const [used, lastMsg, traffic, memberships] = await Promise.all([
    usage(a.id),
    prisma.message.groupBy({ by: ["workspaceId"], where: { workspaceId: { in: wsIds } }, _max: { createdAt: true } }),
    prisma.message.groupBy({ by: ["direction"], where: { workspaceId: { in: wsIds }, createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.membership.findMany({
      where: { workspaceId: { in: wsIds } },
      orderBy: { createdAt: "asc" },
      include: {
        user: { select: { id: true, name: true, email: true, lastLoginAt: true, disabledAt: true, emailVerifiedAt: true, createdAt: true } },
        workspace: { select: { name: true } },
      },
    }),
  ]);

  // One row per person, with their role in each workspace.
  const people = new Map<string, { user: (typeof memberships)[number]["user"]; roles: string[] }>();
  for (const m of memberships) {
    const p = people.get(m.userId) ?? { user: m.user, roles: [] };
    const role = m.role[0].toUpperCase() + m.role.slice(1);
    p.roles.push(a.workspaces.length > 1 ? `${role} in ${m.workspace.name}` : role);
    people.set(m.userId, p);
  }
  const [plans, paying] = await Promise.all([loadPlans(), planOfRazorpay(a.razorpaySubscriptionId && a.razorpayPlanId)]);
  const plan = planIn(plans, a.plan);
  const st = displayStatus(a);
  const access = accountAccess(a);
  const revenue = a.payments.filter((p) => p.status === "captured" && p.mode === "live").reduce((s, p) => s + p.amount, 0) / 100;
  const lastBy = new Map(lastMsg.map((l) => [l.workspaceId, l._max.createdAt]));
  const msgIn = traffic.find((t) => t.direction === "in")?._count._all ?? 0;
  const msgOut = traffic.find((t) => t.direction === "out")?._count._all ?? 0;
  const meters: [string, number, number][] = [
    ["Workspaces", used.workspaces, plan.limits.workspaces],
    ["Team members", used.seats, plan.limits.seats],
    ["Contacts", used.contacts, plan.limits.contacts],
    ["Broadcast messages this month", used.broadcastsPerMonth, plan.limits.broadcastsPerMonth],
  ];

  return (
    <div className="page">
      <Link className="adm-back" href="/admin/accounts">{Icon.arrowLeft} Accounts</Link>
      <div className="page-head adm-detail-head">
        <div className="adm-acc-mark">{a.name.slice(0, 1).toUpperCase()}</div>
        <div style={{ minWidth: 0 }}>
          <h1 className="row wrap" style={{ gap: 10 }}>
            {a.name}
            <span className={`badge ${STATUS_TONE[st] ?? ""}`}>{STATUS_LABEL[st] ?? st}</span>
            {!(a.plan === "trial" && a.status === "trialing") && <span className="badge violet">{plan.name}</span>}
          </h1>
          <p className="muted">
            Owner {a.owner.name} · <a href={`mailto:${a.owner.email}`}>{a.owner.email}</a> · signed up {fmtDate(a.createdAt)}
          </p>
        </div>
        <span className="spacer" />
        <AccountActions
          plans={plans.map((p) => ({ id: p.id, name: p.id === TRIAL ? p.name : `${p.name} · ${rupees(p.price * 100)}${p.active ? "" : " (not on sale)"}` }))}
          account={{
            id: a.id, name: a.name, plan: a.plan, status: a.status,
            trialEndsAt: a.trialEndsAt?.toISOString() ?? null, currentPeriodEnd: a.currentPeriodEnd?.toISOString() ?? null,
            liveSubscription: !!a.razorpaySubscriptionId && a.razorpayMode !== "test" && a.status !== "cancelled",
            users: people.size,
          }}
        />
      </div>

      {!access.active && (
        <div className="adm-alert">{Icon.alert} Sending is off for this account: {access.reason}</div>
      )}

      <div className="adm-detail">
        <div className="adm-detail-main">
          <section className="card">
            <div className="card-head"><h2>Subscription</h2></div>
            <dl className="adm-kv">
              <dt>Plan</dt><dd>{plan.name} · {plan.price ? `${inr(plan.price)} a month` : "free"}{paying && <span className="faint"> (pays {rupees(paying.amount)})</span>}</dd>
              <dt>Status</dt><dd>{STATUS_LABEL[st] ?? st}{a.cancelAtPeriodEnd ? " · cancels at the end of the period" : ""}</dd>
              {a.status === "trialing" ? (
                <><dt>Trial ends</dt><dd>{fmtDate(a.trialEndsAt)} <span className="faint">({ago(a.trialEndsAt)})</span></dd></>
              ) : (
                <><dt>Paid until</dt><dd>{fmtDate(a.currentPeriodEnd)} {a.currentPeriodEnd && <span className="faint">({ago(a.currentPeriodEnd)})</span>}</dd></>
              )}
              <dt>Can send messages</dt><dd>{access.active ? <span className="good">Yes</span> : <span className="bad">No</span>}</dd>
              <dt>Lifetime revenue</dt><dd>{inr(revenue)}</dd>
              <dt>Billing</dt><dd>{a.razorpaySubscriptionId ? <><code>{a.razorpaySubscriptionId}</code>{a.razorpayMode === "test" && <span className="badge amber" style={{ marginLeft: 6 }}>test mode</span>}</> : <span className="faint">No Razorpay subscription (manual or trial)</span>}</dd>
              {a.pendingPlan && (<><dt>Pending plan</dt><dd>{planIn(plans, a.pendingPlan).name} (applies when payment goes through)</dd></>)}
              {plan.whiteLabel && (<><dt>Brand</dt><dd>{a.brandName || <span className="faint">not set</span>}{a.brandColor && <span className="adm-swatch" style={{ background: a.brandColor }} />}</dd></>)}
              <dt>Account ID</dt><dd><code>{a.id}</code></dd>
            </dl>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Usage</h2>
              <span className="muted small">Against the {plan.name} plan · messages in the last 30 days: {msgIn.toLocaleString("en-IN")} received, {msgOut.toLocaleString("en-IN")} sent</span>
            </div>
            <div className="adm-meters">
              {meters.map(([l, u, max]) => {
                const pct = max ? Math.min(100, (u / max) * 100) : 0;
                const over = u > max;
                return (
                  <div key={l}>
                    <div className="row small"><b>{l}</b><span className="spacer" /><span className={over ? "bad" : "muted"}>{u.toLocaleString("en-IN")} of {max.toLocaleString("en-IN")}</span></div>
                    <div className={`meter-track ${over ? "danger" : pct >= 80 ? "warn" : ""}`}><div className="meter-fill" style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card adm-flush">
            <div className="card-head"><h2>Workspaces</h2><span className="badge">{a.workspaces.length}</span></div>
            <table className="table">
              <thead><tr><th>Workspace</th><th>WhatsApp</th><th className="r">Contacts</th><th className="r">Team</th><th className="r">Automations</th><th>Last message</th><th>Created</th></tr></thead>
              <tbody>
                {a.workspaces.map((w) => (
                  <tr key={w.id}>
                    <td><b>{w.name}</b><div className="faint small">{w.timezone}</div></td>
                    <td>{w.waPhoneNumberId ? <span className="badge green">{w.waDisplayNumber ? fmtPhone(w.waDisplayNumber.replace(/\D/g, "")) : "Connected"}</span> : <span className="badge amber">Sandbox</span>}</td>
                    <td className="r">{w._count.contacts.toLocaleString("en-IN")}</td>
                    <td className="r">{w._count.memberships}</td>
                    <td className="r">{w._count.automations}</td>
                    <td>{ago(lastBy.get(w.id))}</td>
                    <td>{fmtDate(w.createdAt)}</td>
                  </tr>
                ))}
                {!a.workspaces.length && <tr><td colSpan={7} className="muted">No workspaces yet.</td></tr>}
              </tbody>
            </table>
          </section>

          <section className="card adm-flush">
            <div className="card-head"><h2>Team logins</h2><span className="badge">{people.size}</span><span className="spacer" /><span className="muted small">Send a password link, sign someone out, or turn a login off</span></div>
            <table className="table">
              <thead><tr><th>Person</th><th>Role</th><th>Last signed in</th><th>Login</th><th /></tr></thead>
              <tbody>
                {[...people.values()].map(({ user: u, roles }) => (
                  <tr key={u.id}>
                    <td><b>{u.name}</b>{u.id === a.ownerId && <span className="badge violet" style={{ marginLeft: 6 }}>owner</span>}<div className="faint small">{u.email}</div></td>
                    <td>{roles.join(", ")}</td>
                    <td>{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : <span className="faint">never</span>}</td>
                    <td>{u.disabledAt ? <span className="badge red">Off since {fmtDate(u.disabledAt)}</span> : <span className="badge green">On</span>}{!u.emailVerifiedAt && <> <span className="badge">Email not confirmed</span></>}</td>
                    <td className="r"><MemberActions user={{ id: u.id, name: u.name, email: u.email, disabled: !!u.disabledAt, verified: !!u.emailVerifiedAt }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card adm-flush">
            <div className="card-head"><h2>Payments</h2><span className="badge">{a.payments.length}</span></div>
            <table className="table">
              <thead><tr><th>Date</th><th>Plan</th><th>Status</th><th className="r">Amount</th><th>Razorpay payment ID</th></tr></thead>
              <tbody>
                {a.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{fmtDateTime(p.createdAt)}</td>
                    <td>{p.plan ? planIn(plans, p.plan).name : "–"}</td>
                    <td><span className={`badge ${PAYMENT_TONE[p.status] ?? ""}`}>{p.status}</span>{p.mode === "test" && <span className="badge amber" style={{ marginLeft: 6 }}>test</span>}</td>
                    <td className="r">{inr(p.amount / 100)}</td>
                    <td><code className="small">{p.razorpayPaymentId}</code></td>
                  </tr>
                ))}
                {!a.payments.length && <tr><td colSpan={5} className="muted">No payments yet.</td></tr>}
              </tbody>
            </table>
          </section>
        </div>

        <aside className="adm-detail-side">
          <NotesPanel accountId={a.id} notes={a.notes.map((n) => ({ id: n.id, author: n.authorName, body: n.body, at: n.createdAt.toISOString() }))} />
          <section className="card">
            <div className="card-head"><h2>Account activity</h2></div>
            <p className="faint small" style={{ marginTop: -8 }}>Sign-ins, billing and setting changes in this account, including changes made here.</p>
            <ul className="adm-timeline">
              {a.auditLogs.map((l) => (
                <li key={l.id}>
                  <div><b>{l.userName ?? "System"}</b> {actionLabel(l.action).toLowerCase()}</div>
                  {l.detail && <div className="faint small adm-ellipsis" title={l.detail}>{l.detail}</div>}
                  <div className="faint small">{fmtDateTime(l.createdAt)}</div>
                </li>
              ))}
              {!a.auditLogs.length && <li className="muted">No activity recorded yet.</li>}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
