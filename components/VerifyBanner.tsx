"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";

/** Shown at the top of the app until the person confirms their email address. */
export default function VerifyBanner({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function resend() {
    setBusy(true);
    try {
      setMsg((await api<{ message: string }>("/api/auth/verify/resend", "POST")).message);
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className="banner banner-info">
      Confirm your email: we sent a link to <b>{email}</b>.{" "}
      <button className="banner-link" disabled={busy} onClick={resend}>
        {busy ? "Sending…" : "Send it again"}
      </button>
      <span role="status">{msg && ` ${msg}`}</span>
    </div>
  );
}
