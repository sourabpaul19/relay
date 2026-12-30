"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, uploadMedia, type UploadedMedia } from "@/lib/client";
import { requestIds } from "@/lib/requestId";
import { countVars, renderTemplate } from "@/lib/util";
import { EVERYONE, type Audience } from "@/lib/audience";
import AudiencePicker, { useAudienceCount } from "./AudiencePicker";
import BroadcastStatus from "./BroadcastStatus";
import { useBroadcastRefresh } from "./useBroadcastRefresh";

type Tpl = { id: string; name: string; body: string; language: string; headerType: string };
type B = {
  id: string;
  name: string;
  template: string;
  audience: string[];
  status: string;
  total: number;
  processed: number;
  scheduledAt: string | null;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  createdAt: string;
};

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

export default function Broadcasts(props: {
  canSend: boolean;
  sandbox: boolean;
  templates: Tpl[];
  stages: { id: string; name: string }[];
  myPhone: string;
  tagCounts: Record<string, number>;
  broadcasts: B[];
}) {
  const { canSend, sandbox, templates, stages, myPhone, tagCounts, broadcasts } = props;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [tplId, setTplId] = useState("");
  const [audience, setAudience] = useState<Audience>(EVERYONE);
  const { count, error: countErr } = useAudienceCount(audience, open);
  const [vars, setVars] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [header, setHeader] = useState<UploadedMedia | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useBroadcastRefresh(broadcasts.some((b) => b.status === "queued" || b.status === "sending"));

  async function cancel(b: B) {
    if (!confirm(`Cancel "${b.name}"? Messages already sent can't be recalled.`)) return;
    try {
      await api(`/api/broadcasts/${b.id}`, "DELETE");
      router.refresh();
    } catch (e) {
      alert((e as Error).message);
    }
  }

  const tpl = templates.find((t) => t.id === tplId);
  const nVars = tpl ? countVars(tpl.body) : 0;
  const needsHeader = !!tpl && ["IMAGE", "VIDEO", "DOCUMENT"].includes(tpl.headerType);
  const scheduledAt = when === "later" && at ? new Date(at) : null;

  const [ids] = useState(requestIds);
  async function send() {
    setErr("");
    if (when === "later" && !scheduledAt) return setErr("Pick a date and time.");
    if (needsHeader && !header) return setErr(`Upload the ${tpl!.headerType.toLowerCase()} for this template's header.`);
    if (!confirm(scheduledAt ? `Schedule "${tpl?.name}" to ${count} contact(s) for ${scheduledAt.toLocaleString()}?` : `Send "${tpl?.name}" to ${count} contact(s) now?`)) return;
    setBusy(true);
    try {
      const payload = {
        name,
        templateId: tplId,
        audience,
        variables: vars.slice(0, nVars),
        headerMediaId: header?.id,
        scheduledAt: scheduledAt?.toISOString(),
      };
      await api("/api/broadcasts", "POST", { ...payload, requestId: ids.idFor(payload) });
      ids.done();
      setHeader(null);
      setWhen("now");
      setAt("");
      setOpen(false);
      setName("");
      setTplId("");
      setVars([]);
      setAudience(EVERYONE);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Broadcasts</h1>
          <p className="muted">Send an approved template to a segment. Opted-out contacts are always excluded.</p>
        </div>
        <span className="spacer" />
        {canSend && (
          <button className="btn btn-primary" onClick={() => setOpen(!open)}>
            New broadcast
          </button>
        )}
      </div>

      {open && (
        <div className="card stack" style={{ marginBottom: 16 }}>
          {sandbox && <div className="notice">Sandbox mode: messages are recorded but not sent to WhatsApp.</div>}
          <div className="grid2">
            <label className="field">
              Broadcast name
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali offer" />
            </label>
            <label className="field">
              Template
              <select
                className="select"
                value={tplId}
                onChange={(e) => {
                  setTplId(e.target.value);
                  const t = templates.find((x) => x.id === e.target.value);
                  const n = t ? countVars(t.body) : 0;
                  setVars(Array.from({ length: n }, (_, i) => (i === 0 ? "{{first_name}}" : "")));
                }}
              >
                <option value="">Choose…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.language})</option>
                ))}
              </select>
            </label>
          </div>
          <AudiencePicker value={audience} onChange={setAudience} tagCounts={tagCounts} stages={stages} />
          {templates.length === 0 && (
            <div className="notice">
              No {sandbox ? "" : "approved "}templates yet. <Link href="/templates">Create one</Link>.
            </div>
          )}
          {tpl && (
            <>
              {needsHeader && (
                <div className="row">
                  <input
                    ref={fileRef}
                    type="file"
                    hidden
                    accept={tpl.headerType === "IMAGE" ? "image/jpeg,image/png" : tpl.headerType === "VIDEO" ? "video/mp4" : "application/pdf"}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      setUploading(true);
                      setErr("");
                      try {
                        setHeader(await uploadMedia(f));
                      } catch (x) {
                        setErr((x as Error).message);
                      }
                      setUploading(false);
                    }}
                  />
                  <button className="btn btn-sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    📎 {uploading ? "Uploading…" : header ? "Replace header" : `Upload ${tpl.headerType.toLowerCase()} header`}
                  </button>
                  {header && <span className="chip">{header.fileName}</span>}
                </div>
              )}
              {nVars > 0 && (
                <div>
                  <div className="small muted" style={{ marginBottom: 6 }}>
                    Variables. Use <span className="mono">{"{{first_name}}"}</span>, <span className="mono">{"{{name}}"}</span>,{" "}
                    <span className="mono">{"{{company}}"}</span> to personalise per contact.
                  </div>
                  <div className="row wrap">
                    {vars.map((v, i) => (
                      <input
                        key={i}
                        className="input"
                        style={{ width: 200 }}
                        placeholder={`{{${i + 1}}}`}
                        value={v}
                        onChange={(e) => setVars((vs) => Object.assign([...vs], { [i]: e.target.value }))}
                      />
                    ))}
                  </div>
                </div>
              )}
              <div className="tpl-preview">{renderTemplate(tpl.body, vars.map((v) => v.replace(/\{\{\s*first_name\s*\}\}/g, "Asha").replace(/\{\{\s*name\s*\}\}/g, "Asha Rao")))}</div>
              <TestSend
                initialPhone={myPhone}
                content={{ templateId: tplId, variables: vars.slice(0, nVars), headerMediaId: header?.id }}
                ready={vars.slice(0, nVars).every((v) => v.trim()) && (!needsHeader || !!header)}
              />
            </>
          )}
          {err && <div className="error">{err}</div>}
          <div className="row wrap">
            <label className="check">
              <input type="radio" name="when" checked={when === "now"} onChange={() => setWhen("now")} /> Send now
            </label>
            <label className="check">
              <input type="radio" name="when" checked={when === "later"} onChange={() => setWhen("later")} /> Schedule for
            </label>
            <input
              type="datetime-local"
              className="input"
              style={{ width: 220 }}
              value={at}
              disabled={when !== "later"}
              onChange={(e) => {
                setAt(e.target.value);
                setWhen("later");
              }}
            />
          </div>
          <div className="row">
            <span className="muted small">{countErr || <>Will send to <b>{count ?? "…"}</b> contact(s)</>}{scheduledAt ? ` on ${scheduledAt.toLocaleString()}` : ""}.</span>
            <span className="spacer" />
            <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || !name.trim() || !tpl || !count} onClick={send}>
              {busy ? "Saving…" : when === "later" ? "Schedule" : "Send now"}
            </button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Broadcast</th>
              <th>Audience</th>
              <th>Recipients</th>
              <th>Delivered</th>
              <th>Read</th>
              <th>Failed</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {broadcasts.map((b) => (
              <tr key={b.id}>
                <td>
                  <Link href={`/broadcasts/${b.id}`} style={{ fontWeight: 600 }}>{b.name}</Link>
                  <div className="faint small mono">{b.template}</div>
                </td>
                <td>
                  <div className="row wrap" style={{ gap: 4 }}>
                    {b.audience.map((a) => <span key={a} className="chip">{a}</span>)}
                    {!b.audience.length && <span className="muted">Everyone</span>}
                  </div>
                </td>
                <td>{b.total}</td>
                <td>{b.delivered} <span className="faint small">{pct(b.delivered, b.total)}</span></td>
                <td>{b.read} <span className="faint small">{pct(b.read, b.total)}</span></td>
                <td>{b.failed ? <span className="badge red">{b.failed}</span> : 0}</td>
                <td className="small" suppressHydrationWarning>
                  <BroadcastStatus b={b} />
                </td>
                <td>
                  {canSend && ["scheduled", "queued", "sending"].includes(b.status) && (
                    <button className="btn btn-sm btn-ghost btn-danger" onClick={() => cancel(b)}>
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {broadcasts.length === 0 && (
              <tr><td colSpan={8} className="empty">No broadcasts yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Sends one copy to your own number, so you can see it on a phone first. */
function TestSend({ initialPhone, content, ready }: { initialPhone: string; content: object; ready: boolean }) {
  const [phone, setPhone] = useState(initialPhone);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setResult(null);
    try {
      const r = await api<{ sandbox: boolean; phone: string }>("/api/broadcasts/test", "POST", { ...content, phone });
      setResult({
        ok: true,
        text: r.sandbox ? "Sandbox mode: everything checks out, but no real message was sent." : `Test sent to ${r.phone}. Check WhatsApp on that phone.`,
      });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row wrap">
        <input
          className="input"
          type="tel"
          style={{ width: 200 }}
          aria-label="Your WhatsApp number"
          placeholder="+91 98765 43210"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <button className="btn btn-sm" type="button" disabled={busy || !ready || !phone.trim()} onClick={send}>
          {busy ? "Sending…" : "Send test to me"}
        </button>
      </div>
      {result && <div className={result.ok ? "notice" : "error"} role="status">{result.text}</div>}
    </div>
  );
}
