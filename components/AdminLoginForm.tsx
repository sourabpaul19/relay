"use client";
import { api } from "@/lib/client";
import { AuthShell, useSubmit } from "./AuthForm";

// Sign-in for the platform admin only. Customer accounts sign in at /login.
export default function AdminLoginForm() {
  const { busy, err, onSubmit } = useSubmit(async (f) => {
    await api("/api/auth/admin/login", "POST", f);
    window.location.href = "/admin";
  });
  return (
    <AuthShell>
      <form method="post" className="stack" onSubmit={onSubmit}>
        <div>
          <h1 style={{ margin: 0 }}>Platform admin</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>For the team that runs this service. Customers sign in on the normal sign-in page.</p>
        </div>
        <label className="field">
          Admin email
          <input className="input" name="email" type="email" required autoComplete="username" />
        </label>
        <label className="field">
          Password
          <input className="input" name="password" type="password" required autoComplete="current-password" />
        </label>
        {err && <div className="error">{err}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? "Please wait…" : "Sign in"}</button>
      </form>
    </AuthShell>
  );
}
