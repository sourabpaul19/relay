"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client";
import { fmtMoney, initials } from "@/lib/util";

type Stage = { id: string; name: string; color: string };
type Deal = {
  id: string;
  name: string;
  company: string;
  dealValue: number;
  stageId: string;
  tags: string[];
  assignee: string | null;
};

export default function Pipeline({ stages, deals: initial }: { stages: Stage[]; deals: Deal[] }) {
  const [deals, setDeals] = useState(initial);
  const [over, setOver] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function move(id: string, stageId: string) {
    const prev = deals;
    if (prev.find((d) => d.id === id)?.stageId === stageId) return;
    setDeals((ds) => ds.map((d) => (d.id === id ? { ...d, stageId } : d)));
    try {
      await api(`/api/contacts/${id}`, "PATCH", { stageId });
    } catch (e) {
      setDeals(prev);
      setErr((e as Error).message);
    }
  }

  const total = deals.reduce((n, d) => n + d.dealValue, 0);
  const won = stages.find((s) => /won/i.test(s.name));
  const wonTotal = won ? deals.filter((d) => d.stageId === won.id).reduce((n, d) => n + d.dealValue, 0) : 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Pipeline</h1>
          <p className="muted">Drag leads between stages. New WhatsApp contacts land in the first stage automatically.</p>
        </div>
        <span className="spacer" />
        <div className="stat"><b>{deals.length}</b><span>leads</span></div>
        <div className="stat" style={{ marginLeft: 20 }}><b>{fmtMoney(total)}</b><span>pipeline value</span></div>
        {won && <div className="stat" style={{ marginLeft: 20 }}><b>{fmtMoney(wonTotal)}</b><span>won</span></div>}
      </div>
      {err && <div className="error" style={{ marginBottom: 12 }}>{err}</div>}
      {stages.length === 0 && <div className="card empty">No stages yet. Add some in <Link href="/settings">Settings</Link>.</div>}
      <div className="board">
        {stages.map((s) => {
          const items = deals.filter((d) => d.stageId === s.id);
          return (
            <div
              key={s.id}
              className={`col ${over === s.id ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(s.id);
              }}
              onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/plain");
                if (id) move(id, s.id);
              }}
            >
              <div className="col-head">
                <span className="dot" style={{ background: s.color }} />
                {s.name}
                <span className="badge">{items.length}</span>
                <span className="spacer" />
                <span className="small muted">{fmtMoney(items.reduce((n, d) => n + d.dealValue, 0))}</span>
              </div>
              <div className="col-body">
                {items.map((d) => (
                  <div
                    key={d.id}
                    className="deal"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}
                  >
                    <div className="row">
                      <Link href={`/inbox?c=${d.id}`} style={{ fontWeight: 600, color: "var(--text)" }}>{d.name}</Link>
                      <span className="spacer" />
                      {d.assignee && <div className="avatar sm" title={d.assignee}>{initials(d.assignee)}</div>}
                    </div>
                    {d.company && <div className="small muted">{d.company}</div>}
                    <div className="row wrap" style={{ marginTop: 6, gap: 4 }}>
                      {d.dealValue > 0 && <span className="badge green">{fmtMoney(d.dealValue)}</span>}
                      {d.tags.slice(0, 3).map((t) => <span key={t} className="chip">{t}</span>)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
