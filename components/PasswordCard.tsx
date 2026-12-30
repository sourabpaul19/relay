"use client";
import { api } from "@/lib/client";
import { useState } from "react";
import { useSubmit } from "./AuthForm";

/** Settings: change your own password. Everyone sees it, whatever their role. */
export default function PasswordCard({ email }: { email: string }) {
  const [done, setDone] = useState(0); // counts changes, so the fields empty after each one
  const { busy, err, onSubmit } = useSubmit(async (f) => {
    if (f.password !== f.confirm) throw new Error("The new passwords don't match.");
    await api("/api/me/password", "POST", { current: f.current, password: f.password });
    setDone((n) => n + 1);
  });
  return (
    <form method="post" className="card stack" onSubmit={onSubmit} key={done}>
      <div>
        <h2 style={{ margin: 0 }}>Your password</h2>
        <p className="muted small" style={{ margin: "4px 0 0" }}>Changing it signs you out on every other device.</p>
      </div>
      {/* Lets password managers know which login this is. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <label className="field">
        Current password
        <input className="input" name="current" type="password" required autoComplete="current-password" />
      </label>
      <label className="field">
        New password
        <input className="input" name="password" type="password" required minLength={8} maxLength={200} autoComplete="new-password" />
      </label>
      <label className="field">
        Confirm new password
        <input className="input" name="confirm" type="password" required minLength={8} maxLength={200} autoComplete="new-password" />
      </label>
      {err ? <div className="error" role="alert">{err}</div> : done > 0 && !busy && <div className="success" role="status">Password changed. Other devices are signed out.</div>}
      <div>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
      </div>
    </form>
  );
}
