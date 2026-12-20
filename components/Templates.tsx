"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { countVars, renderTemplate } from "@/lib/util";
import { EmojiButton } from "./EmojiPicker";

type Btn = { type: string; text: string; url?: string; phone?: string };
type T = {
  id: string;
  name: string;
  language: string;
  category: string;
  body: string;
  status: string;
  headerType: string;
  headerText: string;
  footer: string;
  buttons: Btn[];
};
type QR = { id: string; shortcut: string; body: string };

const STATUS: Record<string, [string, string]> = {
  APPROVED: ["green", "Approved"],
  PENDING: ["amber", "Pending review"],
  REJECTED: ["red", "Rejected"],
  PAUSED: ["red", "Paused"],
  LOCAL: ["", "Sandbox only"],
};

function Preview({ t, vars = [] }: { t: Pick<T, "headerType" | "headerText" | "body" | "footer" | "buttons">; vars?: string[] }) {
  return (
    <div className="tpl-phone">
      <div className="tpl-msg">
        {t.headerType === "TEXT" && t.headerText && <b className="tpl-h">{t.headerText}</b>}
        {["IMAGE", "VIDEO", "DOCUMENT"].includes(t.headerType) && (
          <div className="tpl-media">{t.headerType === "IMAGE" ? "🖼 Image" : t.headerType === "VIDEO" ? "🎬 Video" : "📄 Document"} header</div>
        )}
        <div style={{ whiteSpace: "pre-wrap" }}>{vars.length ? renderTemplate(t.body, vars) : t.body || <span className="faint">Message text…</span>}</div>
        {t.footer && <div className="tpl-f">{t.footer}</div>}
      </div>
      {t.buttons.map((b, i) => (
        <div key={i} className="tpl-btn">
          {b.type === "URL" ? "↗ " : b.type === "PHONE_NUMBER" ? "📞 " : "↩ "}
          {b.text || "Button"}
        </div>
      ))}
    </div>
  );
}

function Editor({ live, onDone }: { live: boolean; onDone: () => void }) {
  const [t, setT] = useState({ name: "", category: "MARKETING", language: "en_US", headerType: "NONE", headerText: "", body: "", footer: "" });
  const [buttons, setButtons] = useState<Btn[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [submit, setSubmit] = useState(live);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof t) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setT({ ...t, [k]: e.target.value });
  const nVars = countVars(t.body);
  const sample = Array.from({ length: nVars }, (_, i) => `[sample ${i + 1}]`);
  const mediaHeader = ["IMAGE", "VIDEO", "DOCUMENT"].includes(t.headerType);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await api("/api/templates", "POST", { ...t, buttons, submit: submit && !mediaHeader });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={save} style={{ marginBottom: 16 }}>
      <div className="tpl-editor">
        <div className="stack">
          <div className="grid3">
            <label className="field">
              Name
              <input className="input mono" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} placeholder="spring_sale" required />
            </label>
            <label className="field">
              Category
              <select className="select" value={t.category} onChange={set("category")}>
                <option value="MARKETING">Marketing</option>
                <option value="UTILITY">Utility</option>
                <option value="AUTHENTICATION">Authentication</option>
              </select>
            </label>
            <label className="field">
              Language
              <input className="input mono" value={t.language} onChange={set("language")} />
            </label>
          </div>
          <div className="grid2">
            <label className="field">
              Header (optional)
              <select className="select" value={t.headerType} onChange={set("headerType")}>
                <option value="NONE">None</option>
                <option value="TEXT">Text</option>
                <option value="IMAGE">Image</option>
                <option value="VIDEO">Video</option>
                <option value="DOCUMENT">Document</option>
              </select>
            </label>
            {t.headerType === "TEXT" && (
              <label className="field">
                Header text
                <input className="input" maxLength={60} value={t.headerText} onChange={set("headerText")} placeholder="Festive sale is live!" />
              </label>
            )}
          </div>
          {mediaHeader && (
            <p className="muted small" style={{ margin: 0 }}>
              You'll attach the actual {t.headerType.toLowerCase()} each time you send. Meta needs a sample to approve media templates, so create these in WhatsApp
              Manager and use <b>Sync from Meta</b>; here they're saved for sandbox testing.
            </p>
          )}
          <label className="field">
            Body. Use {"{{1}}"}, {"{{2}}"}… for variables.
            <span className="with-emoji">
              <textarea ref={bodyRef} className="textarea" required maxLength={1024} value={t.body} onChange={set("body")} placeholder="Hi {{1}}, your appointment is confirmed for {{2}}." style={{ paddingRight: 44 }} />
              <EmojiButton className="emoji-trigger-wrap" fieldRef={bodyRef} value={t.body} onChange={(v) => setT((x) => ({ ...x, body: v.slice(0, 1024) }))} placement="down right" />
            </span>
            <span className="faint" style={{ fontWeight: 400 }}>
              {nVars} variable(s) · {t.body.length}/1024
            </span>
          </label>
          <label className="field">
            Footer (optional)
            <input className="input" maxLength={60} value={t.footer} onChange={set("footer")} placeholder="Reply STOP to unsubscribe" />
          </label>
          <div className="field">
            <span>Buttons (optional)</span>
            {buttons.map((b, i) => (
              <div key={i} className="row">
                <select className="select" style={{ width: 140 }} value={b.type} onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { type: e.target.value, text: x.text } : x)))}>
                  <option value="QUICK_REPLY">Quick reply</option>
                  <option value="URL">Visit website</option>
                  <option value="PHONE_NUMBER">Call number</option>
                </select>
                <input className="input" placeholder="Button text" maxLength={25} value={b.text} onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                {b.type === "URL" && (
                  <input className="input" placeholder="https://…" value={b.url ?? ""} onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                )}
                {b.type === "PHONE_NUMBER" && (
                  <input className="input" placeholder="+919812345678" value={b.phone ?? ""} onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))} />
                )}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setButtons(buttons.filter((_, j) => j !== i))} aria-label="Remove button">
                  ×
                </button>
              </div>
            ))}
            {buttons.length < 10 && (
              <div>
                <button type="button" className="btn btn-sm" onClick={() => setButtons([...buttons, { type: "QUICK_REPLY", text: "" }])}>
                  + Add button
                </button>
              </div>
            )}
          </div>
        </div>
        <div>
          <div className="field" style={{ marginBottom: 6 }}>Preview</div>
          <Preview t={{ ...t, buttons }} vars={sample} />
        </div>
      </div>
      {err && <div className="error" style={{ marginTop: 12 }}>{err}</div>}
      <div className="row" style={{ marginTop: 12 }}>
        {live && !mediaHeader ? (
          <label className="check">
            <input type="checkbox" checked={submit} onChange={(e) => setSubmit(e.target.checked)} /> Submit to Meta for approval
          </label>
        ) : (
          <span className="muted small">{live ? "Saved locally for testing." : "Sandbox: saved locally. Connect WhatsApp to submit for approval."}</span>
        )}
        <span className="spacer" />
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save template"}
        </button>
      </div>
    </form>
  );
}

function QuickReplies({ items, canEdit }: { items: QR[]; canEdit: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [body, setBody] = useState("");
  const qrRef = useRef<HTMLTextAreaElement>(null);
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    const form = e.currentTarget;
    try {
      await api("/api/quick-replies", "POST", Object.fromEntries(new FormData(form)));
      form.reset();
      setBody("");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function remove(id: string) {
    await api(`/api/quick-replies/${id}`, "DELETE");
    router.refresh();
  }
  return (
    <div className="card">
      <h2>Quick replies</h2>
      <p className="muted small">Saved answers your team can insert by typing <b>/</b> in the inbox. Use {"{{first_name}}"} to personalise.</p>
      <div className="table-wrap" style={{ boxShadow: "none" }}>
        <table className="table">
          <tbody>
            {items.map((q) => (
              <tr key={q.id}>
                <td className="mono" style={{ width: 130 }}>/{q.shortcut}</td>
                <td>{q.body}</td>
                {canEdit && (
                  <td style={{ width: 60 }}>
                    <button className="btn btn-sm btn-ghost btn-danger" onClick={() => remove(q.id)}>
                      Delete
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {!items.length && (
              <tr>
                <td className="muted">No quick replies yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <form className="row" onSubmit={add} style={{ marginTop: 12, alignItems: "flex-start" }}>
          <input className="input mono" name="shortcut" placeholder="shortcut" required style={{ width: 140 }} />
          <span className="with-emoji" style={{ flex: 1 }}>
            <textarea ref={qrRef} className="textarea" name="body" placeholder="Message text" required value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 36, height: 36, paddingRight: 44 }} />
            <EmojiButton className="emoji-trigger-wrap" fieldRef={qrRef} value={body} onChange={setBody} placement="up right" />
          </span>
          <button className="btn">Add</button>
        </form>
      )}
      {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}

export default function Templates({ templates, quickReplies, live, canEdit }: { templates: T[]; quickReplies: QR[]; live: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function sync() {
    setErr("");
    setMsg("");
    try {
      const r = await api<{ synced: number }>("/api/templates/sync", "POST");
      setMsg(`Synced ${r.synced} template(s) from Meta.`);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function remove(t: T) {
    if (!confirm(`Remove "${t.name}" from this CRM? (It stays in WhatsApp Manager.)`)) return;
    await api(`/api/templates/${t.id}`, "DELETE");
    router.refresh();
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Templates & quick replies</h1>
          <p className="muted">WhatsApp requires a Meta-approved template to message someone first, or more than 24h after their last message.</p>
        </div>
        <span className="spacer" />
        {canEdit && live && (
          <button className="btn" onClick={sync}>
            Sync from Meta
          </button>
        )}
        {canEdit && !open && (
          <button className="btn btn-primary" onClick={() => setOpen(true)}>
            New template
          </button>
        )}
      </div>
      {msg && <div className="success" style={{ marginBottom: 12 }}>{msg}</div>}
      {err && <div className="error" style={{ marginBottom: 12 }}>{err}</div>}

      {open && (
        <Editor
          live={live}
          onDone={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}

      {templates.length === 0 && <div className="card empty">No templates yet.</div>}
      <div className="tpl-grid">
        {templates.map((t) => {
          const [color, label] = STATUS[t.status] ?? ["", t.status];
          return (
            <div key={t.id} className="card" style={{ margin: 0 }}>
              <div className="row" style={{ marginBottom: 8 }}>
                <b className="mono" style={{ fontSize: 13 }}>{t.name}</b>
                <span className={`badge ${color}`}>{label}</span>
                <span className="spacer" />
                <span className="faint small">
                  {t.category.toLowerCase()} · {t.language}
                </span>
              </div>
              <Preview t={t} />
              {canEdit && (
                <div className="row" style={{ marginTop: 8 }}>
                  <span className="spacer" />
                  <button className="btn btn-sm btn-ghost btn-danger" onClick={() => remove(t)}>
                    Remove
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 24 }}>
        <QuickReplies items={quickReplies} canEdit={canEdit} />
      </div>
    </div>
  );
}
