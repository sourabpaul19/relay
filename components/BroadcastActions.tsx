"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { useBroadcastRefresh } from "./useBroadcastRefresh";

/** "Send again to failed" on a broadcast's results page. Also keeps the page live. */
export default function BroadcastActions({ id, inFlight, resendable }: { id: string; inFlight: boolean; resendable: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useBroadcastRefresh(inFlight);

  async function resend() {
    if (!confirm(`Send this broadcast again to the ${resendable} contact(s) it failed for?`)) return;
    setBusy(true);
    setErr("");
    try {
      await api(`/api/broadcasts/${id}/resend`, "POST", {});
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {resendable > 0 && (
        <button className="btn btn-primary" disabled={busy} onClick={resend}>
          {busy ? "Sending…" : `Send again to failed (${resendable})`}
        </button>
      )}
      {err && <div className="error" role="alert">{err}</div>}
    </>
  );
}
