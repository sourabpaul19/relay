"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "../Icons";
import { Modal, RowMenu, toast, useAdminAction } from "./ui";
import { ago, fmtDate } from "@/lib/adminFormat";

const STATUS_OPTIONS: [string, string][] = [["trialing", "Trial"], ["active", "Active"], ["past_due", "Payment failed"], ["cancelled", "Cancelled"], ["suspended", "Suspended"]];
const DAY = 86400_000;

type Acc = {
  id: string; name: string; plan: string; status: string;
  trialEndsAt: string | null; currentPeriodEnd: string | null; liveSubscription: boolean; users: number;
};
type Dialog = null | "plan" | "trial" | "grant" | "suspend" | "reactivate" | "rename" | "delete";

function DayPicker({ value, onChange, presets }: { value: number; onChange: (n: number) => void; presets: number[] }) {
  return (
    <div className="row wrap">
      {presets.map((p) => (
        <button key={p} type="button" className={`btn btn-sm ${value === p ? "adm-on" : ""}`} onClick={() => onChange(p)}>{p} days</button>
      ))}
      <input className="input" type="number" min={1} max={400} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: 90 }} aria-label="Number of days" />
    </div>
  );
}

export function AccountActions({ account: a, plans }: { account: Acc; plans: { id: string; name: string }[] }) {
  const router = useRouter();
  const { busy, run } = useAdminAction();
  const [open, setOpen] = useState<Dialog>(null);
  const [plan, setPlan] = useState(a.plan);
  const [status, setStatus] = useState(a.status);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(7);
  const [grantPlan, setGrantPlan] = useState(a.plan === "trial" ? plans.find((p) => p.id !== "trial")?.id ?? "" : a.plan);
  const [name, setName] = useState(a.name);
  const [confirmName, setConfirmName] = useState("");

  const show = (d: Dialog, n?: number) => {
    setReason("");
    if (n) setDays(n);
    setOpen(d);
  };
  const close = () => setOpen(null);
  const patch = async (body: Record<string, unknown>, ok: string) => {
    if (await run(`/api/admin/accounts/${a.id}`, "PATCH", body, ok)) close();
  };

  const trialFrom = Math.max(Date.now(), a.trialEndsAt ? new Date(a.trialEndsAt).getTime() : 0);
  const paidFrom = Math.max(Date.now(), a.status === "active" && a.currentPeriodEnd ? new Date(a.currentPeriodEnd).getTime() : 0);

  return (
    <>
      <div className="row wrap adm-actions">
        <button className="btn" onClick={() => show("plan")}>{Icon.billing} Plan and status</button>
        <button className="btn" onClick={() => show("trial", 7)}>{Icon.clock} Extend trial</button>
        <button className="btn" onClick={() => show("grant", 30)}>{Icon.card} Grant paid days</button>
        {a.status === "suspended" ? (
          <button className="btn btn-primary" onClick={() => show("reactivate")}>Reactivate</button>
        ) : (
          <button className="btn btn-danger" onClick={() => show("suspend")}>Suspend</button>
        )}
        <RowMenu
          items={[
            { label: "Rename account", onClick: () => { setName(a.name); show("rename"); } },
            { label: "Copy account ID", onClick: () => { navigator.clipboard.writeText(a.id); toast("Account ID copied."); } },
            { label: "Delete account…", danger: true, onClick: () => { setConfirmName(""); show("delete"); } },
          ]}
        />
      </div>

      {open === "plan" && (
        <Modal title="Plan and status" sub="Changes apply straight away and are recorded in the account's activity. They don't change the customer's Razorpay subscription." onClose={close}>
          <div className="grid2">
            <label className="field">Plan
              <select className="select" value={plan} onChange={(e) => setPlan(e.target.value)}>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="field">Status
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </div>
          <label className="field">Reason (optional, kept in the log)
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Upgraded on request by phone" />
          </label>
          {status === "suspended" && a.status !== "suspended" && <div className="error">To suspend, use the Suspend button so a reason is recorded.</div>}
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || (plan === a.plan && status === a.status) || (status === "suspended" && a.status !== "suspended")} onClick={() => patch({ plan, status, reason }, "Plan and status saved.")}>Save changes</button>
          </div>
        </Modal>
      )}

      {open === "trial" && (
        <Modal title="Extend free trial" sub="Puts the account on the free trial and moves the end date forward. Use it to give a prospect more time to try things." onClose={close}>
          <DayPicker value={days} onChange={setDays} presets={[7, 14, 30]} />
          <div className="muted small">New trial end: <b>{days > 0 ? fmtDate(new Date(trialFrom + days * DAY)) : "–"}</b></div>
          <label className="field">Reason (optional)
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Needed more time to connect WhatsApp" />
          </label>
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || !(days >= 1 && days <= 365)} onClick={() => patch({ extendTrialDays: days, reason }, `Trial extended by ${days} days.`)}>Extend trial</button>
          </div>
        </Modal>
      )}

      {open === "grant" && (
        <Modal title="Grant paid days" sub="For payments outside Razorpay, such as a bank transfer or UPI to your account. The account becomes active until the date below." onClose={close}>
          <label className="field">Plan
            <select className="select" value={grantPlan} onChange={(e) => setGrantPlan(e.target.value)}>
              {plans.filter((p) => p.id !== "trial").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <DayPicker value={days} onChange={setDays} presets={[30, 90, 365]} />
          <div className="muted small">Paid until: <b>{days > 0 ? fmtDate(new Date(paidFrom + days * DAY)) : "–"}</b></div>
          <label className="field">Payment reference (optional)
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. NEFT ref 4471, ₹2,499" />
          </label>
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || !(days >= 1 && days <= 400)} onClick={() => patch({ grantDays: days, plan: grantPlan, reason }, `${days} paid days granted.`)}>Grant {days} days</button>
          </div>
        </Modal>
      )}

      {open === "suspend" && (
        <Modal title={`Suspend ${a.name}?`} sub={`Its ${a.users} team member${a.users === 1 ? "" : "s"} can still sign in and see their data, but nothing can be sent until you reactivate it.`} onClose={close}>
          {a.liveSubscription && <div className="notice">Razorpay keeps charging this account&apos;s subscription. To stop that, cancel the subscription in the Razorpay dashboard too.</div>}
          <label className="field">Reason (required, kept in the log)
            <textarea className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Spam complaints from recipients" />
          </label>
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button className="btn btn-primary adm-danger-btn" disabled={busy || !reason.trim()} onClick={() => patch({ status: "suspended", reason }, "Account suspended.")}>Suspend account</button>
          </div>
        </Modal>
      )}

      {open === "reactivate" && (
        <Modal title={`Reactivate ${a.name}?`} sub="Choose the status it goes back to. Sending works again straight away if its trial or paid period hasn't ended." onClose={close}>
          <label className="field">Status
            <select className="select" value={status === "suspended" ? "active" : status} onChange={(e) => setStatus(e.target.value)}>
              {STATUS_OPTIONS.filter(([v]) => v !== "suspended").map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="field">Note (optional)
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => patch({ status: status === "suspended" ? "active" : status, reason }, "Account reactivated.")}>Reactivate</button>
          </div>
        </Modal>
      )}

      {open === "rename" && (
        <Modal title="Rename account" sub="The customer sees this name on their billing page." onClose={close}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || !name.trim() || name.trim() === a.name} onClick={() => patch({ name }, "Account renamed.")}>Save</button>
          </div>
        </Modal>
      )}

      {open === "delete" && (
        <Modal title={`Delete ${a.name}?`} onClose={close}>
          <div className="error">
            This permanently deletes the account, all its workspaces, contacts, messages, templates, broadcasts and payment records, and the logins of people who belong only to this account. It can't be undone.
          </div>
          {a.liveSubscription ? (
            <p className="muted small" style={{ margin: 0 }}>This account still has a live Razorpay subscription. Cancel it in Razorpay, or set the status to cancelled, before deleting.</p>
          ) : (
            <label className="field">Type <b>{a.name}</b> to confirm
              <input className="input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoFocus />
            </label>
          )}
          <div className="row"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button>
            <button
              className="btn btn-primary adm-danger-btn"
              disabled={busy || a.liveSubscription || confirmName !== a.name}
              onClick={async () => {
                if (await run(`/api/admin/accounts/${a.id}`, "DELETE", { confirm: confirmName }, "Account deleted.")) router.push("/admin/accounts");
              }}
            >
              Delete permanently
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function MemberActions({ user }: { user: { id: string; name: string; email: string; disabled: boolean; verified: boolean } }) {
  const { run } = useAdminAction();
  const act = (action: string) => run(`/api/admin/users/${user.id}`, "POST", { action });
  return (
    <RowMenu
      items={[
        { label: "Email a password link", onClick: () => act("reset_link") },
        { label: "Mark email as confirmed", hidden: user.verified, onClick: () => confirm(`Mark ${user.email} as confirmed? Only do this if you've checked it belongs to ${user.name}.`) && act("verify_email") },
        { label: "Sign out on all devices", onClick: () => act("sign_out") },
        { label: "Turn login off…", danger: true, hidden: user.disabled, onClick: () => confirm(`Turn off ${user.name}'s login (${user.email})? They are signed out now and can't sign in until you turn it back on.`) && act("disable") },
        { label: "Turn login back on", hidden: !user.disabled, onClick: () => act("enable") },
      ]}
    />
  );
}

export function NotesPanel({ accountId, notes }: { accountId: string; notes: { id: string; author: string; body: string; at: string }[] }) {
  const { busy, run } = useAdminAction();
  const [body, setBody] = useState("");
  return (
    <section className="card">
      <div className="card-head"><h2>Internal notes</h2><span className="spacer" />{Icon.lock}</div>
      <p className="faint small" style={{ marginTop: -8 }}>Only platform admins see these.</p>
      <textarea className="textarea" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="e.g. Called the owner on 12 Dec; wants the Agency plan from January." />
      <div className="row" style={{ marginTop: 8 }}>
        <span className="spacer" />
        <button className="btn btn-sm btn-primary" disabled={busy || !body.trim()} onClick={async () => { if (await run(`/api/admin/accounts/${accountId}/notes`, "POST", { body }, "Note added.")) setBody(""); }}>Add note</button>
      </div>
      <ul className="adm-notes">
        {notes.map((n) => (
          <li key={n.id}>
            <div className="adm-note-body">{n.body}</div>
            <div className="row faint small">
              {n.author} · {ago(n.at)}
              <span className="spacer" />
              <button className="btn btn-ghost btn-sm" aria-label="Delete note" onClick={() => confirm("Delete this note?") && run(`/api/admin/notes/${n.id}`, "DELETE", undefined, "Note deleted.")}>{Icon.trash}</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
