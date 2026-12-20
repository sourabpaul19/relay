"use client";
import { useState } from "react";
import { api } from "@/lib/client";

export default function NewWorkspace({ onDone }: { onDone?: () => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api("/api/workspaces", "POST", { name });
      onDone?.();
      window.location.href = "/dashboard";
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={create}>
      <label className="field">
        Business or client name
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      </label>
      {err && <div className="error">{err}</div>}
      <button className="btn btn-primary" disabled={busy || !name.trim()}>
        {busy ? "Creating…" : "Create workspace"}
      </button>
    </form>
  );
}
