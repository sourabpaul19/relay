"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DashboardData, DayPoint, Kpi, StageRow } from "@/lib/analytics";
import { fmtMoney } from "@/lib/util";

export function fmtDuration(secs: number | null | undefined) {
  if (secs == null) return "–";
  if (secs < 60) return `${Math.round(secs)}s`;
  const m = Math.round(secs / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60 ? `${m % 60}m` : ""}`.trim();
  return `${Math.round(h / 24)}d`;
}

const compact = (n: number) => (n >= 10000 ? new Intl.NumberFormat("en-IN", { notation: "compact" }).format(n) : n.toLocaleString("en-IN"));
const fmtDay = (d: string, long = false) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-IN", long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" });

/* ---------- Stat tile ---------- */
function Delta({ kpi, upIsGood, days, isDuration = false }: { kpi: Kpi; upIsGood: boolean; days: number; isDuration?: boolean }) {
  if (kpi.current == null || kpi.previous == null || kpi.previous === 0) {
    return <div className="tile-delta faint">No data for the previous {days} days</div>;
  }
  const diff = kpi.current - kpi.previous;
  if (Math.abs(diff) < 1e-9) return <div className="tile-delta faint">No change vs previous {days} days</div>;
  const good = diff > 0 === upIsGood;
  // Percentages on a tiny base are noise ("+3550%"), so show the absolute change instead.
  const label = isDuration
    ? fmtDuration(Math.abs(diff))
    : kpi.previous < 10
      ? Math.abs(diff).toLocaleString("en-IN")
      : `${Math.abs(Math.round((diff / kpi.previous) * 100))}%`;
  return (
    <div className={`tile-delta ${good ? "good" : "bad"}`}>
      <span aria-hidden>{diff > 0 ? "▲" : "▼"}</span>
      <span className="sr-only">{diff > 0 ? "Up" : "Down"}</span> {label}{" "}
      <span className="faint">vs previous {days} days</span>
    </div>
  );
}

export function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="card tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {children}
    </div>
  );
}

/* ---------- Responsive width ---------- */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function niceMax(v: number) {
  if (v <= 4) return 4;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

/* ---------- Messages per day: line chart with crosshair tooltip ---------- */
const SERIES = [
  { key: "inbound", label: "Received", color: "var(--series-1)" },
  { key: "outbound", label: "Sent", color: "var(--series-2)" },
] as const;

export function MessagesChart({ data }: { data: DayPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 240;
  const M = { top: 12, right: 84, bottom: 26, left: 40 };
  const iw = Math.max(0, width - M.left - M.right);
  const ih = H - M.top - M.bottom;
  const max = niceMax(Math.max(1, ...data.map((d) => Math.max(d.inbound, d.outbound))));
  const x = (i: number) => M.left + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => M.top + ih - (v / max) * ih;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const step = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 70))));
  const path = (k: "inbound" | "outbound") => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join("");

  // End labels: nudge apart if they would overlap.
  const last = data[data.length - 1];
  let ends = SERIES.map((s) => ({ ...s, v: last?.[s.key] ?? 0, y: y(last?.[s.key] ?? 0) }));
  if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 16) {
    const mid = (ends[0].y + ends[1].y) / 2;
    const up = ends[0].y <= ends[1].y ? 0 : 1;
    ends = ends.map((e, i) => ({ ...e, y: mid + (i === up ? -8 : 8) }));
  }

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = data.length <= 1 ? 0 : Math.round((px / r.width) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  }

  const h = hover != null ? data[hover] : null;
  return (
    <div ref={ref} className="chart" style={{ position: "relative" }}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Messages received and sent per day">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={M.left + iw} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis" textAnchor="end" dominantBaseline="middle">
                {compact(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) =>
            i % step === 0 || i === data.length - 1 ? (
              (i === data.length - 1 && i % step !== 0 && (data.length - 1) % step < step / 2) ? null : (
                <text key={d.day} x={x(i)} y={H - 6} className="axis" textAnchor="middle">
                  {fmtDay(d.day)}
                </text>
              )
            ) : null
          )}
          {SERIES.map((s) => (
            <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {ends.map((e) => (
            <text key={e.key} x={M.left + iw + 8} y={e.y} className="end-label" dominantBaseline="middle">
              {e.label} {compact(e.v)}
            </text>
          ))}
          {h && hover != null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} className="crosshair" />
              {SERIES.map((s) => (
                <circle key={s.key} cx={x(hover)} cy={y(h[s.key])} r={4.5} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
              ))}
            </g>
          )}
          <rect
            x={M.left}
            y={M.top}
            width={iw}
            height={ih}
            fill="transparent"
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
      )}
      {h && hover != null && (
        <div
          className="tooltip"
          style={{ left: Math.min(x(hover) + 12, width - 170), top: 8 }}
        >
          <div className="tooltip-title">{fmtDay(h.day, true)}</div>
          {SERIES.map((s) => (
            <div key={s.key} className="row" style={{ gap: 6 }}>
              <span className="swatch" style={{ background: s.color }} />
              {s.label}
              <span className="spacer" />
              <b>{h[s.key].toLocaleString("en-IN")}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Pipeline: horizontal bars ---------- */
function PipelineChart({ rows }: { rows: StageRow[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const label = 120;
  const tip = 44;
  const rowH = 30;
  const barH = 16;
  const max = Math.max(1, ...rows.map((r) => r.count));
  const iw = Math.max(0, width - label - tip);
  const H = rows.length * rowH;
  return (
    <div ref={ref} className="chart" style={{ position: "relative" }}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Contacts per pipeline stage">
          <line x1={label} x2={label} y1={0} y2={H} className="baseline" />
          {rows.map((r, i) => {
            const w = (r.count / max) * iw;
            const cy = i * rowH + rowH / 2;
            return (
              <g key={r.id} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={0} y={i * rowH} width={width} height={rowH} fill={hover === i ? "rgba(0,0,0,0.03)" : "transparent"} />
                <text x={label - 10} y={cy} className="row-label" textAnchor="end" dominantBaseline="middle">
                  {r.name}
                </text>
                {w > 0 && (
                  <path
                    d={`M${label},${cy - barH / 2}h${Math.max(0, w - 4)}a4,4 0 0 1 4,4v${barH - 8}a4,4 0 0 1 -4,4h${-Math.max(0, w - 4)}z`}
                    fill="var(--series-1)"
                  />
                )}
                <text x={label + w + 6} y={cy} className="end-label" dominantBaseline="middle">
                  {r.count.toLocaleString("en-IN")}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && rows[hover] && (
        <div className="tooltip" style={{ left: label + 12, top: hover * rowH + rowH }}>
          <div className="tooltip-title">{rows[hover].name}</div>
          <div>{rows[hover].count.toLocaleString("en-IN")} contacts</div>
          <div className="faint">Deal value {fmtMoney(rows[hover].value)}</div>
        </div>
      )}
    </div>
  );
}

/* ---------- Page ---------- */
export default function Dashboard({ data, workspace, firstName }: { data: DashboardData; workspace: string; firstName: string }) {
  const [showTable, setShowTable] = useState(false);
  const { kpis, days } = data;
  const totals = data.series.reduce((a, d) => ({ in: a.in + d.inbound, out: a.out + d.outbound }), { in: 0, out: 0 });
  const pipelineValue = data.pipeline.reduce((a, s) => a + s.value, 0);
  const waitingFor = data.waiting.oldest ? (Date.now() - new Date(data.waiting.oldest).getTime()) / 1000 : null;

  return (
    <div className="page viz-root">
      <div className="page-head">
        <div>
          <h1>Good to see you, {firstName}</h1>
          <p className="muted">How {workspace} is doing on WhatsApp.</p>
        </div>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="Date range">
          {[7, 30, 90].map((d) => (
            <Link key={d} href={`/dashboard?days=${d}`} className={d === days ? "active" : ""} replace>
              {d} days
            </Link>
          ))}
        </div>
      </div>

      <div className="tiles">
        <Tile label="Conversations" value={compact(kpis.conversations.current ?? 0)}>
          <Delta kpi={kpis.conversations} upIsGood days={days} />
        </Tile>
        <Tile label="New contacts" value={compact(kpis.newContacts.current ?? 0)}>
          <Delta kpi={kpis.newContacts} upIsGood days={days} />
        </Tile>
        <Tile label="Median first response" value={fmtDuration(kpis.medianResponse.current)}>
          <Delta kpi={kpis.medianResponse} upIsGood={false} days={days} isDuration />
        </Tile>
        <Tile label="Waiting for a reply" value={String(data.waiting.count)}>
          {data.waiting.count > 0 ? (
            <div className="tile-delta">
              Oldest waiting {fmtDuration(waitingFor)} · <Link href="/inbox">Open inbox</Link>
            </div>
          ) : (
            <div className="tile-delta faint">Inbox zero 🎉</div>
          )}
        </Tile>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Messages per day</h2>
          <span className="spacer" />
          <div className="legend">
            {SERIES.map((s) => (
              <span key={s.key} className="row" style={{ gap: 6 }}>
                <span className="swatch" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
            {showTable ? "Show chart" : "Show table"}
          </button>
        </div>
        <p className="muted small">
          {totals.in.toLocaleString("en-IN")} received and {totals.out.toLocaleString("en-IN")} sent in the last {days} days, including broadcasts and automated replies.
        </p>
        {showTable ? (
          <div className="table-wrap" style={{ maxHeight: 280 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th style={{ textAlign: "right" }}>Received</th>
                  <th style={{ textAlign: "right" }}>Sent</th>
                </tr>
              </thead>
              <tbody>
                {[...data.series].reverse().map((d) => (
                  <tr key={d.day}>
                    <td>{fmtDay(d.day, true)}</td>
                    <td style={{ textAlign: "right" }}>{d.inbound}</td>
                    <td style={{ textAlign: "right" }}>{d.outbound}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <MessagesChart data={data.series} />
        )}
      </div>

      <div className="grid2" style={{ marginTop: 16, alignItems: "start" }}>
        <div className="card">
          <h2>Team performance</h2>
          <p className="muted small">Replies typed by each person in the last {days} days (automations and broadcasts excluded).</p>
          <table className="table">
            <thead>
              <tr>
                <th>Team member</th>
                <th style={{ textAlign: "right" }}>Replies</th>
                <th style={{ textAlign: "right" }}>Median response</th>
                <th style={{ textAlign: "right" }}>Open chats</th>
              </tr>
            </thead>
            <tbody>
              {data.agents.map((a) => (
                <tr key={a.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{a.name}</td>
                  <td style={{ textAlign: "right" }}>{a.replies.toLocaleString("en-IN")}</td>
                  <td style={{ textAlign: "right" }}>{fmtDuration(a.medianSecs)}</td>
                  <td style={{ textAlign: "right" }}>{a.open}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <div className="row">
            <h2 style={{ margin: 0 }}>Pipeline</h2>
            <span className="spacer" />
            <span className="muted small">Total deal value {fmtMoney(pipelineValue)}</span>
          </div>
          <p className="muted small">Contacts in each stage right now.</p>
          <PipelineChart rows={data.pipeline} />
          <Link href="/pipeline" className="small">
            Open pipeline →
          </Link>
        </div>
      </div>
    </div>
  );
}
