"use client";
import { useState } from "react";
import { Icon } from "../Icons";
import { Modal, RowMenu, useAdminAction } from "./ui";

export function AddAdmin() {
  const { busy, run } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  return (
    <>
      <button className="btn btn-primary" onClick={() => { setName(""); setEmail(""); setOpen(true); }}>{Icon.plus} Add admin</button>
      {open && (
        <Modal title="Add a platform admin" sub="They get an email with a link to choose a password (valid for 48 hours), then sign in at /admin/login. They can do everything you can, including adding and removing admins." onClose={() => setOpen(false)}>
          <label className="field">Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          <label className="field">Work email<input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@yourcompany.com" /></label>
          <p className="faint small" style={{ margin: 0 }}>Use an address that isn&apos;t a customer login: admins and customers are kept separate.</p>
          <div className="row"><span className="spacer" /><button className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || !name.trim() || !email.includes("@")} onClick={async () => { if (await run("/api/admin/team", "POST", { name, email })) setOpen(false); }}>Send invitation</button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function AdminRowActions({ admin, canRemove }: { admin: { id: string; name: string; email: string }; canRemove: boolean }) {
  const { run } = useAdminAction();
  return (
    <RowMenu
      items={[
        { label: "Resend set-password link", onClick: () => run(`/api/admin/team/${admin.id}`, "POST", { action: "resend" }) },
        {
          label: "Remove admin…",
          danger: true,
          hidden: !canRemove,
          onClick: () => confirm(`Remove ${admin.name} (${admin.email}) as a platform admin? They are signed out and can't open the console again.`) && run(`/api/admin/team/${admin.id}`, "DELETE", undefined, `${admin.name} removed.`),
        },
      ]}
    />
  );
}

export function MyAccount({ email }: { email: string }) {
  const { busy, run } = useAdminAction();
  const [f, setF] = useState({ current: "", password: "", confirm: "" });
  const mismatch = f.confirm && f.password !== f.confirm;
  return (
    <div className="grid2 adm-grid" id="me">
      <section className="card">
        <div className="card-head"><h2>Change your password</h2></div>
        <p className="muted small" style={{ marginTop: -6 }}>For {email}. Admin passwords need at least 12 characters. Other sessions are signed out.</p>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("/api/admin/me", "POST", { action: "password", current: f.current, password: f.password })) setF({ current: "", password: "", confirm: "" });
          }}
        >
          <label className="field">Current password<input className="input" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></label>
          <div className="grid2">
            <label className="field">New password<input className="input" type="password" autoComplete="new-password" minLength={12} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
            <label className="field">Repeat new password<input className="input" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></label>
          </div>
          {mismatch && <div className="error">The new passwords don&apos;t match.</div>}
          <div className="row"><span className="spacer" /><button className="btn btn-primary" disabled={busy || !f.current || f.password.length < 12 || f.password !== f.confirm}>Change password</button></div>
        </form>
      </section>
      <section className="card">
        <div className="card-head"><h2>Sessions</h2></div>
        <p className="muted small" style={{ marginTop: -6 }}>
          Admin sign-ins last 12 hours and use their own cookie. If you signed in on a shared or lost device, sign out everywhere else. This device stays signed in.
        </p>
        <button className="btn" disabled={busy} onClick={() => run("/api/admin/me", "POST", { action: "sign_out_others" })}>{Icon.logout} Sign out other sessions</button>
        <hr className="adm-hr" />
        <p className="muted small" style={{ margin: 0 }}>
          From the server you can also create an admin or reset a forgotten admin password with <code>npm run admin:create -- email &quot;Name&quot;</code>.
        </p>
      </section>
    </div>
  );
}
