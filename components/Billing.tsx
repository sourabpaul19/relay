"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import type { Plan } from "@/lib/plans";

type Acc = {
  name: string;
  plan: string;
  status: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasSubscription: boolean;
  active: boolean;
  reason: string | null;
  brandName: string;
  brandColor: string;
};
type Usage = { workspaces: number; seats: number; contacts: number; broadcastsPerMonth: number };
type Pay = { id: string; ref: string; amount: number; status: string; plan: string | null; at: string };

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void };
  }
}

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "–");
const inr = (n: number) => "₹" + n.toLocaleString("en-IN");

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Couldn't load Razorpay. Check your connection and try again."));
    document.body.appendChild(s);
  });
}

const STATUS: Record<string, { label: string; cls: string }> = {
  trialing: { label: "Free trial", cls: "blue" },
  active: { label: "Active", cls: "green" },
  past_due: { label: "Payment failed", cls: "amber" },
  cancelled: { label: "Cancelled", cls: "" },
  suspended: { label: "Suspended", cls: "red" },
};

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, (used / limit) * 100);
  const level = used > limit ? "danger" : used >= limit ? "full" : pct >= 80 ? "warn" : "ok";
  return (
    <div className="meter">
      <div className="row small">
        <span>{label}</span>
        <span className="spacer" />
        <span className={level === "ok" ? "muted" : ""}>
          <b>{used.toLocaleString("en-IN")}</b> of {limit.toLocaleString("en-IN")}
          {level === "danger" ? " · over limit" : level === "full" ? " · limit reached" : level === "warn" ? " · almost full" : ""}
        </span>
      </div>
      <div className={`meter-track ${level === "full" ? "warn" : level}`} role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label={label}>
        <div className="meter-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function Billing({
  account,
  plans,
  current,
  usage,
  payments,
  configured,
  highlight,
}: {
  account: Acc;
  plans: Plan[];
  current: Plan;
  usage: Usage;
  payments: Pay[];
  configured: boolean;
  highlight: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const st = STATUS[account.status] ?? { label: account.status, cls: "" };
  const paid = account.plan !== "trial" && account.status !== "cancelled";

  async function choose(plan: Plan) {
    setErr("");
    setMsg("");
    setBusy(plan.id);
    try {
      const r = await api<{ keyId: string; subscriptionId: string; name: string; description: string; prefill: Record<string, string> }>(
        "/api/billing/subscribe",
        "POST",
        { plan: plan.id }
      );
      await loadCheckout();
      const rz = new window.Razorpay!({
        key: r.keyId,
        subscription_id: r.subscriptionId,
        name: r.name,
        description: r.description,
        prefill: r.prefill,
        theme: { color: "#0f7a5c" },
        handler: async (resp: Record<string, string>) => {
          try {
            await api("/api/billing/verify", "POST", resp);
            setMsg(`You're on the ${plan.name} plan. Thank you!`);
            router.refresh();
          } catch (e) {
            setErr((e as Error).message + " If you were charged, your plan will update within a few minutes.");
          }
          setBusy(null);
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rz.on("payment.failed", () => setErr("The payment didn't go through. You haven't been charged; try another method."));
      rz.open();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  }

  async function cancel() {
    if (!confirm("Cancel your subscription? You keep access until the end of the current billing period.")) return;
    setBusy("cancel");
    try {
      await api("/api/billing/cancel", "POST");
      setMsg("Your subscription will end at the close of this billing period.");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(null);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Billing</h1>
          <p className="muted">Plan and usage for {account.name}. WhatsApp conversation fees are billed by Meta directly to your WhatsApp Business account.</p>
        </div>
      </div>

      {err && <div className="error" style={{ marginBottom: 12 }}>{err}</div>}
      {msg && <div className="success" style={{ marginBottom: 12 }}>{msg}</div>}

      <div className="grid2" style={{ alignItems: "start" }}>
        <div className="card">
          <div className="row">
            <h2 style={{ margin: 0 }}>{current.name}</h2>
            <span className={`badge ${st.cls}`}>{st.label}</span>
            <span className="spacer" />
            {current.price > 0 && <b>{inr(current.price)}/month</b>}
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>
            {account.status === "trialing" && <>Trial ends {fmtDate(account.trialEndsAt)}.</>}
            {account.status === "active" && !account.cancelAtPeriodEnd && <>Renews {fmtDate(account.currentPeriodEnd)}.</>}
            {account.cancelAtPeriodEnd && <>Ends {fmtDate(account.currentPeriodEnd)}; it won't renew.</>}
            {account.status === "past_due" && <>Razorpay is retrying your payment. Check your card or UPI mandate.</>}
            {account.status === "cancelled" && <>Access ended {fmtDate(account.currentPeriodEnd)}.</>}
          </p>
          {!account.active && account.reason && <div className="notice">{account.reason}</div>}
          {account.hasSubscription && paid && !account.cancelAtPeriodEnd && (
            <button className="btn btn-ghost btn-sm btn-danger" onClick={cancel} disabled={!!busy} style={{ marginTop: 8, paddingLeft: 0 }}>
              Cancel subscription
            </button>
          )}
        </div>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Usage</h2>
          <Meter label="Workspaces" used={usage.workspaces} limit={current.limits.workspaces} />
          <Meter label="Team members (incl. pending invites)" used={usage.seats} limit={current.limits.seats} />
          <Meter label="Contacts" used={usage.contacts} limit={current.limits.contacts} />
          <Meter label="Broadcast messages this month" used={usage.broadcastsPerMonth} limit={current.limits.broadcastsPerMonth} />
        </div>
      </div>

      <h2 style={{ marginTop: 28 }}>Plans</h2>
      {!configured && (
        <div className="notice" style={{ marginBottom: 12 }}>
          Online payments aren't configured on this server yet (set the RAZORPAY_* variables). Contact support to change plans.
        </div>
      )}
      <div className="plans">
        {plans.map((p) => {
          const isCurrent = p.id === account.plan && paid;
          return (
            <div key={p.id} className={`card plan ${highlight === p.id ? "plan-highlight" : ""} ${isCurrent ? "plan-current" : ""}`}>
              <div className="row">
                <h3 style={{ margin: 0 }}>{p.name}</h3>
                {isCurrent && <span className="badge green">Current</span>}
              </div>
              <div className="plan-price">
                {inr(p.price)}
                <span className="muted small"> /month + GST</span>
              </div>
              <p className="muted small">{p.tagline}</p>
              <ul className="ticks">
                {p.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
              <button
                className={`btn ${isCurrent ? "" : "btn-primary"}`}
                disabled={isCurrent || !!busy || !configured}
                onClick={() => choose(p)}
              >
                {busy === p.id ? "Opening checkout…" : isCurrent ? "Your plan" : paid ? `Switch to ${p.name}` : `Choose ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ marginTop: 8 }}>
        Pay by card, UPI AutoPay or netbanking through Razorpay. Switching plans starts the new plan right away.
      </p>

      <h2 style={{ marginTop: 28 }}>Payment history</h2>
      {payments.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Reference</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td>{fmtDate(p.at)}</td>
                  <td style={{ textTransform: "capitalize" }}>{p.plan ?? "–"}</td>
                  <td>{inr(p.amount / 100)}</td>
                  <td>
                    <span className={`badge ${p.status === "captured" ? "green" : p.status === "failed" ? "red" : ""}`}>{p.status}</span>
                  </td>
                  <td className="mono">{p.ref}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No payments yet.</p>
      )}
    </div>
  );
}
