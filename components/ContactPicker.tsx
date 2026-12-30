"use client";
import { useState } from "react";
import { fmtPhone } from "@/lib/util";

export type ContactOpt = { id: string; name: string; phone: string };

/** Search and pick one customer; shows the picked one with a Change button. */
export default function ContactPicker({
  contacts,
  picked,
  onPick,
}: {
  contacts: ContactOpt[];
  picked: ContactOpt | null;
  onPick: (c: ContactOpt | null) => void;
}) {
  const [q, setQ] = useState("");
  if (picked) {
    return (
      <div className="row appt-picked">
        <span className="avatar-sm">{(picked.name || "#").slice(0, 1).toUpperCase()}</span>
        <b>{picked.name || fmtPhone(picked.phone)}</b>
        <span className="faint small">{fmtPhone(picked.phone)}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onPick(null)}>Change</button>
      </div>
    );
  }
  const text = q.trim().toLowerCase();
  const digits = text.replace(/[\s+()-]/g, "");
  const matches = contacts.filter((c) => !text || c.name.toLowerCase().includes(text) || (/^\d+$/.test(digits) && c.phone.includes(digits))).slice(0, 8);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <input className="input" autoFocus placeholder="Search a customer by name or number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Customer" />
      <div className="appt-pick-list">
        {matches.map((c) => (
          <button key={c.id} type="button" onClick={() => onPick(c)}>
            <b>{c.name || fmtPhone(c.phone)}</b>
            <span className="faint small">{fmtPhone(c.phone)}</span>
          </button>
        ))}
        {!matches.length && <span className="faint small">No customer found. Customers appear here once they message you or are added in Contacts.</span>}
      </div>
    </div>
  );
}
