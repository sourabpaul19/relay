"use client";
import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { ReportData } from "@/lib/reports";
import { fmtMoney } from "@/lib/util";
import { MessagesChart, Tile, fmtDuration } from "./Dashboard";
import { Icon } from "./Icons";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const num = (n: number) => n.toLocaleString("en-IN");
const fmtDate = (s: string) => new Date(s + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function Rate({ value, of }: { value: number; of: number }) {
  const r = of ? value / of : 0;
  return (
    <div className="rate" title={`${num(value)} of ${num(of)}`}>
      <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, r * 100)}%` }} /></div>
      <b>{of ? `${Math.round(r * 100)}%` : "–"}</b>
    </div>
  );
}

function Section({ title, sub, csv, children, actions }: { title: string; sub?: string; csv?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {sub && <div className="small muted" style={{ marginTop: 2 }}>{sub}</div>}
        </div>
        <span className="spacer" />
        {actions}
        {csv && (
          <a className="btn btn-sm no-print" href={csv} download>
            {Icon.download} CSV
          </a>
        )}
      </div>
      {children}
    </div>
  );
}

/* ---------- Busiest hours: weekday × hour heatmap (single-hue sequential scale) ---------- */
function Heatmap({ grid }: { grid: number[][] }) {
  const [tip, setTip] = useState<{ d: number; h: number; x: number; y: number } | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(0, ...grid.flat());
  const step = (v: number) => (v === 0 || max === 0 ? 0 : Math.min(5, Math.ceil((v / max) * 5)));
  const total = grid.flat().reduce((a, b) => a + b, 0);
  let peak = { d: 0, h: 0, v: -1 };
  grid.forEach((r, d) => r.forEach((v, h) => v > peak.v && (peak = { d, h, v })));
  const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

  if (!total) return <div className="empty">No customer messages in this period.</div>;
  return (
    <div className="viz-root">
      <div className="row small muted" style={{ marginBottom: 10 }}>
        <span>
          Busiest: <b style={{ color: "var(--text)" }}>{DOW[peak.d]} {hh(peak.h)}–{hh((peak.h + 1) % 24)}</b> ({num(peak.v)} messages)
        </span>
        <span className="spacer" />
        <div className="hm-legend" aria-hidden>
          Fewer {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} style={{ background: `var(--seq-${i})` }} />)} More
        </div>
        <button className="btn btn-sm btn-ghost" onClick={() => setTable(!table)}>{table ? "Show chart" : "Show table"}</button>
      </div>
      {table ? (
        <div className="table-wrap" style={{ boxShadow: "none" }}>
          <table className="table small">
            <thead>
              <tr><th>Day</th>{Array.from({ length: 24 }, (_, h) => <th key={h} className="r">{h}</th>)}</tr>
            </thead>
            <tbody>
              {grid.map((r, d) => (
                <tr key={d}><td>{DOW[d]}</td>{r.map((v, h) => <td key={h} className="r num">{v || ""}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="heatmap" onMouseLeave={() => setTip(null)} role="img" aria-label={`Customer messages by weekday and hour. Busiest ${DOW[peak.d]} at ${hh(peak.h)}.`}>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="hm-hour">{h % 3 === 0 ? h : ""}</span>
          ))}
          {grid.map((r, d) => (
            <div key={d} style={{ display: "contents" }}>
              <span className="hm-day">{DOW[d]}</span>
              {r.map((v, h) => (
                <span
                  key={h}
                  className="hm-cell"
                  style={{ background: `var(--seq-${step(v)})` }}
                  onMouseEnter={(e) => {
                    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                    const c = e.currentTarget.getBoundingClientRect();
                    setTip({ d, h, x: c.left - box.left + c.width / 2, y: c.top - box.top });
                  }}
                />
              ))}
            </div>
          ))}
          {tip && (
            <div className="tooltip" style={{ left: Math.max(0, tip.x - 75), top: tip.y - 52 }}>
              <div className="tooltip-title">{DOW[tip.d]} {hh(tip.h)}–{hh((tip.h + 1) % 24)}</div>
              {num(grid[tip.d][tip.h])} customer message{grid[tip.d][tip.h] === 1 ? "" : "s"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Bars({ rows, color = "var(--series-1)" }: { rows: { label: string; value: number; sub?: string; color?: string }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <div className="empty">Nothing to show yet.</div>;
  return (
    <div className="stack viz-root" style={{ gap: 9 }}>
      {rows.map((r) => (
        <div key={r.label} className="row" style={{ gap: 10 }} title={`${r.label}: ${num(r.value)}${r.sub ? ` · ${r.sub}` : ""}`}>
          <span className="small" style={{ width: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
          <div className="bar-track" style={{ flex: 1, height: 10 }}>
            <div className="bar-fill" style={{ width: `${(r.value / max) * 100}%`, background: r.color ?? color }} />
          </div>
          <span className="small num" style={{ minWidth: 34, textAlign: "right", fontWeight: 600 }}>{num(r.value)}</span>
          {r.sub && <span className="small faint num" style={{ minWidth: 70, textAlign: "right" }}>{r.sub}</span>}
        </div>
      ))}
    </div>
  );
}

export default function Reports({ data, workspace }: { data: ReportData; workspace: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const r = data.range;
  const [from, setFrom] = useState(r.from);
  const [to, setTo] = useState(r.to);
  const [custom, setCustom] = useState(r.preset === "custom");
  const t = data.totals;

  const rangeQs = r.preset === "custom" ? `range=custom&from=${r.from}&to=${r.to}` : `range=${r.preset}`;
  const csv = (type: string) => `/api/reports/export?type=${type}&${rangeQs}`;
  const go = (qs: string) => startTransition(() => router.replace(`${pathname}?${qs}`, { scroll: false }));

  return (
    <div className="page" style={{ opacity: pending ? 0.65 : 1, transition: "opacity .15s" }}>
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="muted">
            {workspace} · {fmtDate(r.from)} – {fmtDate(r.to)} · {data.timezone}
          </p>
        </div>
        <span className="spacer" />
        <div className="seg no-print">
          {(["7", "30", "90"] as const).map((p) => (
            <button key={p} className={!custom && r.preset === p ? "active" : ""} onClick={() => { setCustom(false); go(`range=${p}`); }}>
              {p} days
            </button>
          ))}
          <button className={custom ? "active" : ""} onClick={() => setCustom(true)}>{Icon.calendar} Custom</button>
        </div>
        <button className="btn no-print" onClick={() => window.print()} title="Print or save as PDF">Print / PDF</button>
      </div>

      {custom && (
        <form
          className="card row wrap no-print"
          style={{ marginBottom: 16, gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            go(`range=custom&from=${from}&to=${to}`);
          }}
        >
          <label className="field">From<input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} required /></label>
          <label className="field">To<input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required /></label>
          <button className="btn btn-primary" style={{ alignSelf: "flex-end" }}>Apply</button>
          <span className="small faint" style={{ alignSelf: "flex-end", marginBottom: 8 }}>Up to one year.</span>
        </form>
      )}

      <div className="tiles">
        <Tile label="Conversations" value={num(t.conversations)}><div className="tile-delta">customers who messaged you</div></Tile>
        <Tile label="New contacts" value={num(t.newContacts)}><div className="tile-delta">added in this period</div></Tile>
        <Tile label="Median first response" value={fmtDuration(t.medianResponse)}>
          <div className="tile-delta">{pct(t.within15)} answered within 15 min</div>
        </Tile>
        <Tile label="Messages received" value={num(t.received)}><div className="tile-delta">{num(t.sent)} sent</div></Tile>
      </div>
      <div className="tiles">
        <Tile label="Team replies" value={num(t.teamReplies)}><div className="tile-delta">{num(t.notes)} internal notes</div></Tile>
        <Tile label="Automated replies" value={num(t.automated)}><div className="tile-delta">sent by automations</div></Tile>
        <Tile label="Broadcast messages" value={num(t.broadcast)}><div className="tile-delta">template messages to lists</div></Tile>
        <Tile label="Delivered · read" value={`${pct(t.deliveryRate)} · ${pct(t.readRate)}`}>
          <div className={`tile-delta ${t.failed ? "bad" : ""}`}>{num(t.failed)} failed</div>
        </Tile>
      </div>

      <div className="viz-root">
        <Section title="Messages per day" sub="Everything except internal notes" csv={csv("daily")}>
          <MessagesChart data={data.series} />
        </Section>
      </div>

      <Section title="Busiest hours" sub={`When customers message you (${data.timezone}). Staff these hours first.`} csv={csv("hours")}>
        <Heatmap grid={data.heatmap} />
      </Section>

      <Section title="Team performance" sub="Replies typed by each person. Automations and broadcasts are excluded." csv={csv("team")}>
        <div className="table-wrap" style={{ boxShadow: "none" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Team member</th>
                <th className="r">Replies</th>
                <th className="r">Conversations</th>
                <th className="r">Median first response</th>
                <th style={{ width: 200 }}>Answered within 15 min</th>
                <th className="r">Open now</th>
              </tr>
            </thead>
            <tbody className="viz-root">
              {data.team.map((m) => (
                <tr key={m.id}>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{m.name}</td>
                  <td className="r num">{num(m.replies)}</td>
                  <td className="r num">{num(m.conversations)}</td>
                  <td className="r num">{fmtDuration(m.medianSecs)}</td>
                  <td>{m.within15 == null ? <span className="faint">–</span> : <Rate value={Math.round(m.within15 * 100)} of={100} />}</td>
                  <td className="r num">{num(m.open)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Broadcast performance" sub="A reply counts when the customer wrote back within 72 hours." csv={csv("broadcasts")}>
        {data.broadcasts.length === 0 ? (
          <div className="empty">No broadcasts in this period.</div>
        ) : (
          <div className="table-wrap" style={{ boxShadow: "none" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Broadcast</th>
                  <th className="r">Recipients</th>
                  <th style={{ width: 150 }}>Delivered</th>
                  <th style={{ width: 150 }}>Read</th>
                  <th style={{ width: 150 }}>Replied</th>
                  <th className="r">Failed</th>
                </tr>
              </thead>
              <tbody className="viz-root">
                {data.broadcasts.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{b.name}</div>
                      <div className="small faint" suppressHydrationWarning>
                        {b.template} · {b.when ? new Date(b.when).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : ""} · {b.status}
                      </div>
                    </td>
                    <td className="r num">{num(b.total)}</td>
                    <td><Rate value={b.delivered} of={b.total} /></td>
                    <td><Rate value={b.read} of={b.total} /></td>
                    <td><Rate value={b.replied} of={b.total} /></td>
                    <td className="r num" style={{ color: b.failed ? "var(--danger)" : undefined }}>{num(b.failed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid2" style={{ marginTop: 16 }}>
        <Section title="Automations" sub="Messages sent and customers reached" csv={csv("automations")}>
          <Bars rows={data.automations.map((a) => ({ label: a.name, value: a.messages, sub: `${num(a.contacts)} people` }))} />
        </Section>
        <Section title="Top tags" sub="Contacts per tag (all time)" csv={csv("tags")}>
          <Bars rows={data.tags.map((x) => ({ label: x.tag, value: x.n }))} />
        </Section>
      </div>

      <Section title="Pipeline today" sub="Contacts and deal value in each stage" csv={csv("pipeline")}>
        <Bars rows={data.pipeline.map((p) => ({ label: p.name, value: p.count, sub: fmtMoney(p.value), color: p.color }))} />
      </Section>
    </div>
  );
}
