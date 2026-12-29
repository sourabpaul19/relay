"use client";
import { useState } from "react";
import { useAdminAction } from "./ui";

type View = {
  mode: "test" | "live";
  active: boolean;
  keyId: string;
  hasKeySecret: boolean;
  hasWebhookSecret: boolean;
  unreadable: boolean;
  fromEnv: boolean;
  missing: string[];
  lastWebhook: string | null;
};
type Check = { problems: string[]; notes: string[] };

const Saved = () => <span className="badge green" style={{ marginLeft: 6 }}>saved, encrypted</span>;

export default function RazorpaySettings({ view: v, testSubs }: { view: View; testSubs: number }) {
  const { busy, run } = useAdminAction();
  const [check, setCheck] = useState<Check | null>(null);
  const live = v.mode === "live";
  const show = (r: unknown) => r && setCheck((r as { check?: Check }).check ?? null);

  function activate() {
    const ends = testSubs ? ` ${testSubs} account${testSubs === 1 ? "" : "s"} on a test subscription will lose paid access.` : "";
    const text = live
      ? `Switch to live mode? Customers will pay real money from now on.${ends}`
      : "Switch to test mode? New customers can't subscribe until you switch back. Existing live subscriptions keep renewing.";
    if (confirm(text)) run("/api/admin/razorpay", "POST", { action: "activate", mode: v.mode });
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>{live ? "Live keys" : "Test keys (sandbox)"}</h2>
        {v.active && <span className={`badge ${live ? "green" : "amber"}`}>In use</span>}
        <span className="spacer" />
        <span className={`badge ${v.missing.length ? "" : "green"}`}>{v.missing.length === 3 ? "Not set up" : v.missing.length ? "Incomplete" : "Complete"}</span>
      </div>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const r = await run("/api/admin/razorpay", "PATCH", { mode: v.mode, ...Object.fromEntries(new FormData(form)) });
          if (!r) return;
          show(r);
          for (const n of ["keySecret", "webhookSecret"]) (form.elements.namedItem(n) as HTMLInputElement).value = "";
        }}
      >
        {v.unreadable && <div className="error">The saved secrets can&apos;t be read, because the server&apos;s encryption key was changed. Enter them again.</div>}
        {v.fromEnv && <div className="notice">These come from the server&apos;s environment variables. Save here to manage them in this console instead.</div>}
        <label className="field">
          Key ID
          <input className="input mono" name="keyId" defaultValue={v.keyId} placeholder={`rzp_${v.mode}_…`} autoComplete="off" required />
        </label>
        <label className="field">
          <span>Key secret{v.hasKeySecret && <Saved />}</span>
          <input className="input mono" name="keySecret" type="password" autoComplete="new-password" placeholder={v.hasKeySecret ? "Leave blank to keep the saved secret" : ""} />
        </label>
        <label className="field">
          <span>Webhook secret{v.hasWebhookSecret && <Saved />}</span>
          <input className="input mono" name="webhookSecret" type="password" autoComplete="new-password" placeholder={v.hasWebhookSecret ? "Leave blank to keep the saved secret" : "The secret you typed when adding the webhook"} />
        </label>
        <div className="small muted">Last {v.mode} webhook received: {v.lastWebhook ?? "none yet"}</div>
        {check && !check.problems.length && <div className="success">Razorpay accepted the keys, and every plan on sale is ready.</div>}
        {check?.problems.map((p) => <div key={p} className="error">{p}</div>)}
        {check?.notes.map((p) => <div key={p} className="notice">{p}</div>)}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn btn-primary" disabled={busy}>Save</button>
          <button type="button" className="btn" disabled={busy || !v.hasKeySecret} onClick={async () => show(await run("/api/admin/razorpay", "POST", { action: "check", mode: v.mode }))}>
            Check with Razorpay
          </button>
          <span className="spacer" />
          {!v.active && (
            <button type="button" className="btn" disabled={busy || (live && v.missing.length > 0)} onClick={activate}>
              {live ? "Go live" : "Switch to test mode"}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

export function TestersCard({ testers }: { testers: string[] }) {
  const { busy, run } = useAdminAction();
  const [text, setText] = useState(testers.join("\n"));
  return (
    <section className="card stack">
      <div className="card-head"><h2>Testers</h2></div>
      <p className="muted small" style={{ margin: 0 }}>
        In test mode, a test card gives real access to a plan. So on the production site only these account owners can check out while test mode is on.
      </p>
      <label className="field">
        Login emails, one per line
        <textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="owner@example.com" />
      </label>
      <div><button className="btn" disabled={busy} onClick={() => run("/api/admin/razorpay", "PATCH", { testers: text })}>Save testers</button></div>
    </section>
  );
}
