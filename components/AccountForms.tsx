"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client";
import { AuthShell, useSubmit } from "./AuthForm";

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const { busy, err, onSubmit } = useSubmit(async (f) => {
    await api("/api/auth/forgot", "POST", f);
    setSent(true);
  });
  return (
    <AuthShell>
      <h1>Reset your password</h1>
      {sent ? (
        <>
          <div className="success">If an account exists for that email, we've sent a reset link. It works for 1 hour.</div>
          <Link href="/login">Back to sign in</Link>
        </>
      ) : (
        <form method="post" className="stack" onSubmit={onSubmit}>
          <p className="muted">Enter your email and we'll send you a link to choose a new password.</p>
          <label className="field">
            Email
            <input className="input" name="email" type="email" required autoComplete="email" />
          </label>
          {err && <div className="error">{err}</div>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
          <Link href="/login" className="small" style={{ textAlign: "center" }}>
            Back to sign in
          </Link>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const { busy, err, onSubmit } = useSubmit(async (f) => {
    if (f.password !== f.confirm) throw new Error("The passwords don't match.");
    const r = await api<{ admin?: boolean }>("/api/auth/reset", "POST", { token, password: f.password });
    setIsAdmin(!!r.admin);
    setDone(true);
  });
  return (
    <AuthShell>
      <h1>Choose a new password</h1>
      {!token ? (
        <div className="error">This link is missing its token. Request a new one from the sign-in page.</div>
      ) : done ? (
        <>
          <div className="success">Password updated. You've been signed out on all other devices.</div>
          <Link className="btn btn-primary" href={isAdmin ? "/admin" : "/login"}>
            {isAdmin ? "Open the admin console" : "Sign in"}
          </Link>
        </>
      ) : (
        <form method="post" className="stack" onSubmit={onSubmit}>
          <label className="field">
            New password
            <input className="input" name="password" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          <label className="field">
            Confirm password
            <input className="input" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          {err && <div className="error">{err}</div>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : "Update password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmailForm({ token }: { token: string }) {
  const [email, setEmail] = useState("");
  const { busy, err, onSubmit } = useSubmit(async () => {
    setEmail((await api<{ email: string }>("/api/auth/verify", "POST", { token })).email);
  });
  return (
    <AuthShell>
      <h1>Confirm your email</h1>
      {!token ? (
        <div className="error">This link is incomplete. Open it from the email again, or sign in to get a new one.</div>
      ) : email ? (
        <>
          <div className="success">{email} is confirmed. Thank you!</div>
          <Link className="btn btn-primary" href="/dashboard">
            Continue
          </Link>
        </>
      ) : (
        <form method="post" className="stack" onSubmit={onSubmit}>
          <p className="muted">Press the button to confirm this email address is yours.</p>
          {err && <div className="error">{err}</div>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Confirming…" : "Confirm email"}
          </button>
          {err && (
            <Link href="/dashboard" className="small" style={{ textAlign: "center" }}>
              Open the app
            </Link>
          )}
        </form>
      )}
    </AuthShell>
  );
}

type InviteInfo = { workspace: string; email: string; role: string; existingUser: boolean; signedInAs: string | null };

export function AcceptInviteForm({ token, info }: { token: string; info: InviteInfo | null }) {
  const { busy, err, onSubmit } = useSubmit(async (f) => {
    await api("/api/auth/invite", "POST", { ...f, token });
    window.location.href = "/inbox";
  });
  if (!info) {
    return (
      <AuthShell>
        <h1>Invite not valid</h1>
        <div className="error">This invite link is invalid or has expired. Ask your admin to send a new one.</div>
        <Link href="/login">Go to sign in</Link>
      </AuthShell>
    );
  }
  const wrongUser = info.existingUser && info.signedInAs !== info.email;
  return (
    <AuthShell>
      <div>
        <h1>Join {info.workspace}</h1>
        <p className="muted">
          You've been invited as <b>{info.role}</b> using <b>{info.email}</b>.
        </p>
      </div>
      {wrongUser ? (
        <>
          <div className="notice">
            You already have an account. Sign in as {info.email}, then open this invite link again.
            {info.signedInAs && <> (You're currently signed in as {info.signedInAs}.)</>}
          </div>
          <Link className="btn btn-primary" href="/login">
            Sign in
          </Link>
        </>
      ) : (
        <form method="post" className="stack" onSubmit={onSubmit}>
          {!info.existingUser && (
            <>
              <label className="field">
                Your name
                <input className="input" name="name" required autoComplete="name" />
              </label>
              <label className="field">
                Choose a password
                <input className="input" name="password" type="password" required minLength={8} autoComplete="new-password" />
              </label>
            </>
          )}
          {err && <div className="error">{err}</div>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Joining…" : "Accept invite"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
