"use client";
import { useState } from "react";
import Link from "next/link";
import type { AccountUsage, Flag, PlatformReport } from "@/lib/platformReports";
import { niceMax, useWidth } from "./Dashboard";
import { Icon } from "./Icons";

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const num = (n: number) => n.toLocaleString("en-IN");
const compactInr = (n: number) => "₹" + (n >= 100000 ? new Intl.NumberFormat("en-IN", { notation: "compact" }).format(n) : n.toLocaleString("en-IN"));
const monthLabel = (k: string, long = false) =>
  new Date(k + "-15T12:00:00Z").toLocaleDateString("en-IN", { month: "short", year: long ? "numeric" : "2-digit" });
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "–");
const MONTH_PRESETS = [3, 6, 12]; // keep in step with lib/platformReports.ts
const STATUS_CLS:Record<string, string> = { active: "green", trialing: "blue", past_due: "amber", suspended: "red" };

const FLAGS: Record<Flag, { label: string; cls: string; help: string }> = {
  payment_failed: { label: "Payment failed", cls: "red", help: "Renewal failed; Razorpay is retrying during the grace period." },
  at_risk: { label: "At risk", cls: "amber", help: "Paying, but no WhatsApp messages in the last 14 days." },
  near_limit: { label: "Near limit", cls: "violet", help: "Using 80% or more of a plan limit: a good time to suggest an upgrade." },
  trial_ending: { label: "Trial ending", cls: "blue", help: "Free trial ends within 3 days." },
  never_used: { label: "Not set up", cls: "", help: "No WhatsApp number connected and no messages, 3+ days after sign-up." },
};
const FLAG_ORDER: Flag[] = ["payment_failed", "at_risk", "near_limit", "trial_ending", "never_used"];

function Section({ title, sub, csv, children }: { title: string; sub?: string; csv?: string; children: React.ReactNode }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {sub && <div className="small muted" style={{ marginTop: 2 }}>{sub}</div>}
        </div>
        <span className="spacer" />
        {csv && (
          <a className="btn btn-sm" href={csv} download>
            {Icon.download} CSV
          </a>
        )}
      </div>
      {children}
    </div>
  );
}

/* ---------- Revenue collected per month: single-series columns ---------- */
function RevenueChart({ data }: { data: PlatformReport["monthly"] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 220;
  const M = { top: 12, right: 8, bottom: 26, left: 56 };
  const iw = Math.max(0, width - M.left - M.right);
  const ih = H - M.top - M.bottom;
  const max = niceMax(Math.max(1, ...data.map((d) => d.revenue)));
  const slot = data.length ? iw / data.length : 0;
  const bw = Math.max(4, Math.min(44, slot * 0.6));
  const y = (v: number) => M.top + ih - (v / max) * ih;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const h = hover != null ? data[hover] : null;
  if (!data.some((d) => d.revenue > 0))
    return <div className="empty">No payments collected in this period yet. Revenue appears here once customers pay through Razorpay.</div>;
  return (
    <div ref={ref} className="chart" style={{ position: "relative" }}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Revenue collected per month">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={M.left + iw} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis" textAnchor="end" dominantBaseline="middle">{compactInr(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = M.left + slot * i + slot / 2;
            const top = y(d.revenue);
            const hgt = M.top + ih - top;
            const r = Math.min(4, bw / 2, hgt);
            return (
              <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={cx - slot / 2} y={M.top} width={slot} height={ih} fill="transparent" />
                {hgt > 0 && (
                  <path
                    d={`M${cx - bw / 2},${M.top + ih}V${top + r}Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top}H${cx + bw / 2 - r}Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r}V${M.top + ih}Z`}
                    fill="var(--series-1)"
                    opacity={hover == null || hover === i ? 1 : 0.55}
                  />
                )}
                <text x={cx} y={H - 6} className="axis" textAnchor="middle">{monthLabel(d.month)}</text>
              </g>
            );
          })}
          <line x1={M.left} x2={M.left + iw} y1={M.top + ih} y2={M.top + ih} className="baseline" />
        </svg>
      )}
      {h && hover != null && (
        <div className="tooltip" style={{ left: Math.min(M.left + slot * hover + slot / 2 + 12, width - 180), top: 8 }}>
          <div className="tooltip-title">{monthLabel(h.month, true)}</div>
          <div className="row" style={{ gap: 6 }}>Revenue<span className="spacer" /><b>{inr(h.revenue)}</b></div>
          <div className="row" style={{ gap: 6 }}>New paying accounts<span className="spacer" /><b>{h.newPaying}</b></div>
          <div className="row" style={{ gap: 6 }}>Sign-ups<span className="spacer" /><b>{h.signups}</b></div>
        </div>
      )}
    </div>
  );
}

function Meter({ used, limit }: { used: number; limit: number }) {
  const r = limit ? used / limit : 0;
  return (
    <div title={`${num(used)} of ${num(limit)}`} style={{ minWidth: 90 }}>
      <div className="small" style={{ fontVariantNumeric: "tabular-nums" }}>
        {num(used)} <span className="faint">/ {num(limit)}</span>
      </div>
      <div className={`meter-track ${r >= 1 ? "danger" : r >= 0.8 ? "warn" : ""}`}>
        <div className="meter-fill" style={{ width: `${Math.min(100, r * 100)}%` }} />
      </div>
    </div>
  );
}

export default function PlatformReports({ months, report }: { months: number; report: PlatformReport }) {
  const [filter, setFilter] = useState<Flag | "all">("all");
  const [q, setQ] = useState("");
  const [showMonthTable, setShowMonthTable] = useState(false);
  const t = report.totals;
  const csv = (type: string) => `/api/admin/reports/export?type=${type}&months=${months}`;
  const period = `${monthLabel(report.months[0], true)} – ${monthLabel(report.months[report.months.length - 1], true)}`;

  const needle = q.trim().toLowerCase();
  const rows: AccountUsage[] = report.accounts.filter(
    (a) =>
      (filter === "all" || a.flags.includes(filter)) &&
      (!needle || a.name.toLowerCase().includes(needle) || a.email.toLowerCase().includes(needle))
  );

  return (
    <div className="page viz-root">
      <div className="page-head">
        <div>
          <h1>Platform reports</h1>
          <p className="muted">All customer accounts · {period} · months in India time</p>
        </div>
        <span className="spacer" />
        <div className="seg">
          {MONTH_PRESETS.map((m) => (
            <Link key={m} href={`/admin/reports?months=${m}`} className={m === months ? "active" : ""}>
              {m} months
            </Link>
          ))}
        </div>
      </div>

      <div className="tiles">
        <div className="card tile">
          <div className="tile-label">Monthly recurring revenue</div>
          <div className="tile-value">{inr(t.mrr)}</div>
          <div className="tile-delta">{inr(t.arr)} a year at this rate</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Paying accounts</div>
          <div className="tile-value">{num(t.paying)}</div>
          <div className="tile-delta">{inr(t.arpa)} average a month · {num(t.trialing)} on trial</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Revenue collected</div>
          <div className="tile-value">{inr(t.revenue)}</div>
          <div className="tile-delta">captured Razorpay payments in {months} months</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Trial to paid</div>
          <div className="tile-value">{t.conversion == null ? "–" : `${Math.round(t.conversion * 100)}%`}</div>
          <div className="tile-delta">of {num(t.conversionOf)} finished trials from {num(t.signups)} sign-ups</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Active accounts, last 7 days</div>
          <div className="tile-value">{num(t.active7)}</div>
          <div className="tile-delta">of {num(t.accounts)} accounts in total</div>
        </div>
        <div className="card tile">
          <div className="tile-label">WhatsApp numbers connected</div>
          <div className="tile-value">{num(t.connected)}</div>
          <div className="tile-delta">of {num(t.workspaces)} workspaces</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Messages received</div>
          <div className="tile-value">{num(t.messagesIn)}</div>
          <div className="tile-delta">from customers, all accounts</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Messages sent</div>
          <div className="tile-value">{num(t.messagesOut)}</div>
          <div className="tile-delta">replies, automations and broadcasts</div>
        </div>
      </div>

      <Section title="Revenue and growth by month" sub="Revenue is money collected through Razorpay in that month; new paying = accounts whose first payment fell in that month." csv={csv("monthly")}>
        <div className="row small" style={{ marginBottom: 8 }}>
          <span className="legend" style={{ visibility: report.monthly.some((m) => m.revenue > 0) ? "visible" : "hidden" }}><span className="row" style={{ gap: 5 }}><span className="swatch" style={{ background: "var(--series-1)" }} />Revenue collected</span></span>
          <span className="spacer" />
          <button className="btn btn-sm btn-ghost" onClick={() => setShowMonthTable((v) => !v)}>{showMonthTable ? "Hide table" : "Show table"}</button>
        </div>
        <RevenueChart data={report.monthly} />
        {showMonthTable && (
          <table className="table" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>Month</th>
                <th style={{ textAlign: "right" }}>Sign-ups</th>
                <th style={{ textAlign: "right" }}>New paying</th>
                <th style={{ textAlign: "right" }}>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {[...report.monthly].reverse().map((m) => (
                <tr key={m.month}>
                  <td>{monthLabel(m.month, true)}</td>
                  <td style={{ textAlign: "right" }}>{num(m.signups)}</td>
                  <td style={{ textAlign: "right" }}>{num(m.newPaying)}</td>
                  <td style={{ textAlign: "right" }}>{inr(m.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Plans" sub="Accounts on each plan right now, and the recurring revenue they bring." csv={csv("plans")}>
        <table className="table">
          <thead>
            <tr>
              <th>Plan</th>
              <th style={{ textAlign: "right" }}>Price</th>
              <th style={{ textAlign: "right" }}>Accounts</th>
              <th style={{ textAlign: "right" }}>Paying</th>
              <th style={{ textAlign: "right" }}>On trial</th>
              <th style={{ textAlign: "right" }}>Cancelled</th>
              <th style={{ textAlign: "right" }}>Suspended</th>
              <th style={{ width: 220 }}>Share of MRR</th>
            </tr>
          </thead>
          <tbody>
            {report.plans.map((p) => (
              <tr key={p.plan}>
                <td><b>{p.name}</b></td>
                <td style={{ textAlign: "right" }}>{p.price ? inr(p.price) : "Free"}</td>
                <td style={{ textAlign: "right" }}>{num(p.accounts)}</td>
                <td style={{ textAlign: "right" }}>{num(p.paying)}</td>
                <td style={{ textAlign: "right" }}>{num(p.trialing)}</td>
                <td style={{ textAlign: "right" }}>{num(p.cancelled)}</td>
                <td style={{ textAlign: "right" }}>{num(p.suspended)}</td>
                <td>
                  <div className="rate" title={inr(p.mrr)}>
                    <div className="bar-track"><div className="bar-fill" style={{ width: `${t.mrr ? (p.mrr / t.mrr) * 100 : 0}%` }} /></div>
                    <b style={{ minWidth: 70 }}>{inr(p.mrr)}</b>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Accounts and usage"
        sub={`Messages are for the last ${months} months; limits are for the current plan. Busiest accounts first. Counts only: no message content.`}
        csv={csv("accounts")}
      >
        <div className="row wrap" style={{ marginBottom: 12, gap: 8 }}>
          <input className="input" placeholder="Search account or owner email" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />
          <div className="seg">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>All {report.accounts.length}</button>
            {FLAG_ORDER.map((f) => (
              <button key={f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)} title={FLAGS[f].help}>
                {FLAGS[f].label} {report.flagCounts[f]}
              </button>
            ))}
          </div>
          <span className="spacer" />
          <a className="btn btn-sm" href={csv("payments")} download>{Icon.download} Payments CSV</a>
        </div>
        {filter !== "all" && <p className="small muted" style={{ marginTop: 0 }}>{FLAGS[filter].help}</p>}
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Plan</th>
                <th style={{ textAlign: "right" }}>MRR</th>
                <th style={{ textAlign: "right" }}>Received</th>
                <th style={{ textAlign: "right" }}>Sent</th>
                <th>Team</th>
                <th>Contacts</th>
                <th>Broadcasts this month</th>
                <th>Numbers</th>
                <th>Last active</th>
                <th style={{ textAlign: "right" }}>Lifetime revenue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <b>{a.name}</b>
                    <div className="faint small">{a.email} · since {day(a.createdAt)}</div>
                    {a.flags.length > 0 && (
                      <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>
                        {a.flags.map((f) => <span key={f} className={`badge ${FLAGS[f].cls}`} title={FLAGS[f].help}>{FLAGS[f].label}</span>)}
                      </div>
                    )}
                  </td>
                  <td>
                    <span style={{ textTransform: "capitalize" }}>{a.plan}</span>
                    <div><span className={`badge ${STATUS_CLS[a.status] ?? ""}`}>{a.status.replace("_", " ")}</span></div>
                  </td>
                  <td style={{ textAlign: "right" }}>{a.mrr ? inr(a.mrr) : "–"}</td>
                  <td style={{ textAlign: "right" }}>{num(a.messagesIn)}</td>
                  <td style={{ textAlign: "right" }}>{num(a.messagesOut)}</td>
                  <td><Meter used={a.seats} limit={a.seatsLimit} /></td>
                  <td><Meter used={a.contacts} limit={a.contactsLimit} /></td>
                  <td><Meter used={a.broadcastsMonth} limit={a.broadcastsLimit} /></td>
                  <td>{a.connected} <span className="faint">of {a.workspaces}</span></td>
                  <td>{day(a.lastActive)}</td>
                  <td style={{ textAlign: "right" }}>{inr(a.revenue)}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={11} className="muted">No accounts match.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
