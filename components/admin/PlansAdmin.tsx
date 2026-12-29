"use client";
import { useState } from "react";
import { chargedPaise, GST_PERCENT, planFeatures, rupees, TRIAL, type Plan } from "@/lib/plans";
import { Modal, RowMenu, useAdminAction } from "./ui";

type Row = Plan & { accounts: number; used: boolean; razorpay: { mode: string; id: string | null }[] };

const BLANK: Plan = {
  id: "", name: "", price: 0, gst: true, tagline: "", whiteLabel: false, extras: [], popular: false, active: true,
  limits: { workspaces: 1, seats: 3, contacts: 2000, broadcastsPerMonth: 5000 },
};

export default function PlansAdmin({ plans, hasKeys }: { plans: Row[]; hasKeys: boolean }) {
  const { busy, run } = useAdminAction();
  const [editing, setEditing] = useState<Plan | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const paid = plans.filter((p) => p.id !== TRIAL);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Plans</h1>
          <p className="muted">What customers can buy. Relay creates each plan in Razorpay for you, so there are no plan IDs to copy.</p>
        </div>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={() => setEditing(BLANK)}>New plan</button>
      </div>
      {!hasKeys && (
        <div className="notice" style={{ marginBottom: 12 }}>
          Razorpay keys aren&apos;t set up yet. Add them under <a href="/admin/razorpay">Billing settings</a> to take payments.
        </div>
      )}
      {problems.map((p) => (
        <div key={p} className="error" style={{ marginBottom: 12 }}>
          The plan is saved here, but Razorpay didn&apos;t accept it. {p} Relay tries again when a customer checks out.
        </div>
      ))}
      <div className="table-wrap">
        <table className="table adm-table">
          <thead>
            <tr><th>Plan</th><th>Price a month</th><th>Limits</th><th>Accounts</th><th>Razorpay</th><th aria-label="Actions" /></tr>
          </thead>
          <tbody>
            {plans.map((p) => {
              const i = paid.findIndex((x) => x.id === p.id);
              const trial = p.id === TRIAL;
              return (
                <tr key={p.id}>
                  <td>
                    <b>{p.name}</b>
                    {p.popular && <span className="badge green" style={{ marginLeft: 6 }}>Most popular</span>}
                    {!p.active && <span className="badge" style={{ marginLeft: 6 }}>Not on sale</span>}
                    <div className="faint small">{p.tagline}</div>
                  </td>
                  <td>
                    {trial ? "Free" : rupees(p.price * 100)}
                    {!trial && p.gst && <div className="faint small">{rupees(chargedPaise(p))} with GST</div>}
                  </td>
                  <td className="small">{planFeatures({ ...p, extras: [] }).map((f) => <div key={f}>{f}</div>)}</td>
                  <td>{p.accounts}</td>
                  <td className="small">
                    {trial || !p.active ? <span className="faint">–</span> : p.razorpay.length ? (
                      p.razorpay.map((r) => <div key={r.mode} title={r.id ?? undefined}>{r.mode}: {r.id ? <span className="good">ready</span> : <span className="faint">created at first checkout</span>}</div>)
                    ) : <span className="faint">no keys yet</span>}
                  </td>
                  <td>
                    <div className="row" style={{ justifyContent: "flex-end" }}>
                      <button className="btn btn-sm" onClick={() => setEditing(p)}>Edit</button>
                      {!trial && (
                        <RowMenu
                          items={[
                            { label: "Move up", hidden: i === 0, onClick: () => run(`/api/admin/plans/${p.id}`, "PATCH", { move: "up" }) },
                            { label: "Move down", hidden: i === paid.length - 1, onClick: () => run(`/api/admin/plans/${p.id}`, "PATCH", { move: "down" }) },
                            { label: "Copy as a new plan", onClick: () => setEditing({ ...p, id: "", name: `${p.name} copy`.slice(0, 40), popular: false }) },
                            {
                              label: "Delete", danger: true, hidden: p.used,
                              onClick: () => { if (confirm(`Delete the ${p.name} plan? No account uses it.`)) run(`/api/admin/plans/${p.id}`, "DELETE"); },
                            },
                          ]}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <Editor
          key={editing.id || "new"}
          plan={editing}
          accounts={plans.find((p) => p.id === editing.id)?.accounts ?? 0}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            const r = await run(editing.id ? `/api/admin/plans/${editing.id}` : "/api/admin/plans", editing.id ? "PATCH" : "POST", body);
            if (!r) return;
            setProblems((r as { problems?: string[] }).problems ?? []);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function Editor({ plan: p, accounts, busy, onClose, onSave }: { plan: Plan; accounts: number; busy: boolean; onClose: () => void; onSave: (body: unknown) => void }) {
  const trial = p.id === TRIAL;
  const [f, setF] = useState({
    name: p.name, tagline: p.tagline, price: p.price ? String(p.price) : "", gst: p.gst, whiteLabel: p.whiteLabel, popular: p.popular, active: p.active,
    extras: p.extras.join("\n"), maxWorkspaces: String(p.limits.workspaces), maxSeats: String(p.limits.seats),
    maxContacts: String(p.limits.contacts), maxBroadcasts: String(p.limits.broadcastsPerMonth),
  });
  type Text = "name" | "tagline" | "price" | "maxWorkspaces" | "maxSeats" | "maxContacts" | "maxBroadcasts";
  type Flag = "gst" | "whiteLabel" | "popular" | "active";
  const text = (k: Text, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="field">{label}<input className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></label>
  );
  const num = (k: Text, label: string) => text(k, label, { type: "number", min: 1, step: 1, required: true, inputMode: "numeric" });
  const tick = (k: Flag, label: string) => (
    <label className="row small"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /> {label}</label>
  );
  const price = Number(f.price);
  const priced = Number.isInteger(price) && price > 0;
  const newCharge = !!p.id && !trial && priced && chargedPaise({ price, gst: f.gst }) !== chargedPaise(p);

  return (
    <Modal wide title={p.id ? `Edit ${p.name}` : "New plan"} sub={trial ? "Every new account starts here. It's free and can't be sold or removed." : undefined} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
        <div className="grid2">
          {text("name", "Name", { required: true, maxLength: 40, autoFocus: true })}
          {text("tagline", "Tagline", { maxLength: 100 })}
        </div>
        {!trial && (
          <>
            {num("price", "Price a month (₹)")}
            {tick("gst", `Add ${GST_PERCENT}% GST on top. Untick if you aren't registered for GST or the price already includes it.`)}
            {priced && <div className="notice">Customers are charged <b>{rupees(chargedPaise({ price, gst: f.gst }))}</b> every month.</div>}
          </>
        )}
        <div className="grid2">
          {num("maxWorkspaces", "WhatsApp numbers (workspaces)")}
          {num("maxSeats", "Team members")}
          {num("maxContacts", "Contacts")}
          {num("maxBroadcasts", "Broadcast messages a month")}
        </div>
        {tick("whiteLabel", "White-label branding: the account can use its own name and colour")}
        <label className="field">
          More lines for the plan card, one per line
          <textarea className="input" rows={3} value={f.extras} onChange={(e) => setF({ ...f, extras: e.target.value })} />
          <span className="faint small">Text only. The limits above are listed automatically.</span>
        </label>
        {!trial && tick("popular", "Mark as most popular")}
        {!trial && tick("active", "On sale. Untick to stop new sign-ups; accounts already on it keep it.")}
        {accounts > 0 && (
          <div className="notice">
            {accounts} account{accounts === 1 ? " is" : "s are"} on this plan. New limits apply to them right away.
            {newCharge && " Current subscribers keep paying their old price; the new price is for new subscriptions."}
          </div>
        )}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : p.id ? "Save plan" : "Create plan"}</button>
        </div>
      </form>
    </Modal>
  );
}
