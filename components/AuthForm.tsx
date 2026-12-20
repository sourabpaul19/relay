"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client";
import { safePath } from "@/lib/safePath";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "Relay";

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-card stack">
        <Link href="/" className="brand" style={{ color: "var(--text)", textDecoration: "none" }}>
          <div className="brand-mark">{APP_NAME.slice(0, 1)}</div> {APP_NAME}
        </Link>
        {children}
      </div>
    </div>
  );
}

/** Small helper for single-purpose auth forms (forgot / reset / invite). */
export function useSubmit(fn: (data: Record<string, FormDataEntryValue>) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await fn(Object.fromEntries(new FormData(e.currentTarget)));
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  return { busy, err, onSubmit };
}

export default function AuthForm({ mode, plan }: { mode: "login" | "signup"; plan?: string }) {
  const { busy, err, onSubmit } = useSubmit(async (f) => {
    await api(`/api/auth/${mode}`, "POST", { ...f, terms: f.terms === "on" });
    const next = mode === "login" ? safePath(new URLSearchParams(window.location.search).get("next")) : "/dashboard";
    window.location.href = mode === "signup" && plan ? `/billing?plan=${encodeURIComponent(plan)}` : next;
  });

  return (
    <AuthShell>
      <form method="post" className="stack" onSubmit={onSubmit}>
        <div>
          <h1>{mode === "login" ? "Welcome back" : "Start your free trial"}</h1>
          <p className="muted">{mode === "login" ? "Sign in to your WhatsApp CRM." : "14 days free. No card needed."}</p>
        </div>
        {mode === "signup" && (
          <>
            <label className="field">
              Your name
              <input className="input" name="name" required autoComplete="name" />
            </label>
            <label className="field">
              Business name
              <input className="input" name="business" required placeholder="e.g. Bloom Bakery" />
            </label>
          </>
        )}
        <label className="field">
          Work email
          <input className="input" name="email" type="email" required autoComplete="email" />
        </label>
        <label className="field">
          <span className="row">
            Password
            <span className="spacer" />
            {mode === "login" && (
              <Link href="/forgot-password" style={{ fontWeight: 500 }}>
                Forgot password?
              </Link>
            )}
          </span>
          <input
            className="input"
            name="password"
            type="password"
            required
            minLength={mode === "signup" ? 8 : undefined}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
          {mode === "signup" && (
            <span className="faint" style={{ fontWeight: 400 }}>
              At least 8 characters.
            </span>
          )}
        </label>
        {mode === "signup" && (
          <label className="check">
            <input type="checkbox" name="terms" required />
            <span>
              I agree to the{" "}
              <Link href="/terms" target="_blank">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy" target="_blank">
                Privacy Policy
              </Link>
            </span>
          </label>
        )}
        {err && <div className="error">{err}</div>}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
        <p className="muted small" style={{ textAlign: "center" }}>
          {mode === "login" ? (
            <>
              New here? <Link href="/signup">Start a free trial</Link>
            </>
          ) : (
            <>
              Already have an account? <Link href="/login">Sign in</Link>
            </>
          )}
        </p>
      </form>
    </AuthShell>
  );
}
