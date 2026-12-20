"use client";
// Settings cards: each person's own reminder channels, and the workspace's WhatsApp reminder template.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { fmtPhone } from "@/lib/util";
import { Icon } from "./Icons";

type Prefs = { email: string; emailReminders: boolean; emailDigest: boolean; phone: string; whatsappReminders: boolean; whatsappDigest: boolean; digestHour: number; emailConfigured: boolean };
export type TemplateOption = { id: string; name: string; status: string; category: string; body: string; usable: boolean };

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? "on" : ""}`} disabled={disabled} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function Channel({ icon, title, desc, children }: { icon: React.ReactNode; title: string; desc: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="channel">
      <span className="channel-ic">{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="channel-title">{title}</div>
        <div className="small muted">{desc}</div>
      </div>
      {children}
    </div>
  );
}

export function MyNotificationsCard({ live, waNumber }: { live: boolean; waNumber: string }) {
  const [p, setP] = useState<Prefs | null>(null);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, setBusy] = useState("");

  useEffect(() => {
    api<Prefs>("/api/me").then((r) => {
      setP(r);
      setPhone(r.phone ? fmtPhone(r.phone) : "");
    }, () => {});
  }, []);

  async function save(patch: Partial<Prefs>, ok = "Saved.") {
    if (!p) return;
    setMsg({});
    setBusy(Object.keys(patch)[0] ?? "");
    const before = p;
    setP({ ...p, ...patch });
    try {
      const r = await api<Partial<Prefs>>("/api/me", "PATCH", patch);
      setP((cur) => (cur ? { ...cur, ...r } : cur));
      if (r.phone !== undefined) setPhone(r.phone ? fmtPhone(r.phone) : "");
      setMsg({ ok });
    } catch (e) {
      setP(before);
      setMsg({ err: (e as Error).message });
    }
    setBusy("");
  }

  async function test() {
    setMsg({});
    setBusy("test");
    try {
      const r = await api<{ mode: string; reason?: string }>("/api/me/whatsapp-test", "POST");
      setMsg(
        r.mode === "sandbox"
          ? { ok: "Sandbox mode: the test was written to the server log. Connect WhatsApp to send it for real." }
          : r.mode === "skipped"
            ? { err: r.reason }
            : { ok: `Sent${r.mode === "template" ? " using the approved template" : ""}. Check WhatsApp.` }
      );
    } catch (e) {
      setMsg({ err: (e as Error).message });
    }
    setBusy("");
  }

  const phoneChanged = p && phone.replace(/\D/g, "") !== p.phone;

  return (
    <div className="card stack">
      <div>
        <h2 style={{ margin: 0 }}>Your follow-up reminders</h2>
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          Choose how you hear about follow-ups assigned to you. Only you see these settings.
        </p>
      </div>
      {!p ? (
        <div className="muted small">Loading…</div>
      ) : (
        <div className="channels">
          <Channel icon={Icon.bell} title="In the app" desc="Bell, pop-up and desktop alert. Always on.">
            <span className="badge green">On</span>
          </Channel>
          <Channel icon={Icon.mail} title="Email when one is due" desc={<>Sent to {p.email}{!p.emailConfigured && " · email isn't set up on this server yet, so it goes to the server log"}</>}>
            <Switch label="Email when a follow-up is due" on={p.emailReminders} disabled={busy === "emailReminders"} onChange={(v) => save({ emailReminders: v })} />
          </Channel>
          <Channel icon={Icon.clock} title={`Email morning summary at ${p.digestHour} AM`} desc="Overdue and today's follow-ups in one email, only on days you have some.">
            <Switch label="Morning summary email" on={p.emailDigest} disabled={busy === "emailDigest"} onChange={(v) => save({ emailDigest: v })} />
          </Channel>
          <Channel
            icon={Icon.whatsapp}
            title="WhatsApp when one is due"
            desc={live ? <>Sent from your business number {waNumber || ""}.</> : "This workspace is in sandbox mode, so messages go to the server log."}
          >
            <Switch
              label="WhatsApp when a follow-up is due"
              on={p.whatsappReminders}
              disabled={busy === "whatsappReminders" || !p.phone}
              onChange={(v) => save({ whatsappReminders: v })}
            />
          </Channel>
          <Channel
            icon={Icon.sun}
            title={`WhatsApp morning summary at ${p.digestHour} AM`}
            desc="Overdue and today's follow-ups in one WhatsApp message, only on days you have some."
          >
            <Switch label="WhatsApp morning summary" on={p.whatsappDigest} disabled={busy === "whatsappDigest" || !p.phone} onChange={(v) => save({ whatsappDigest: v })} />
          </Channel>
          <form
            className="row wa-number"
            onSubmit={(e) => {
              e.preventDefault();
              save({ phone }, phone.trim() ? "WhatsApp number saved." : "WhatsApp number removed.");
            }}
          >
            <label className="field" style={{ flex: 1, minWidth: 220 }}>
              Your WhatsApp number
              <input className="input" inputMode="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            {phoneChanged && <button className="btn btn-sm">Save number</button>}
            {!phoneChanged && p.phone && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={test} disabled={busy === "test"}>
                {busy === "test" ? "Sending…" : "Send a test"}
              </button>
            )}
          </form>
          {(p.whatsappReminders || p.whatsappDigest) && live && (
            <p className="small muted" style={{ margin: 0 }}>
              Tip: send any message to {waNumber || "the business number"} from your phone each day. WhatsApp then lets reminders arrive as normal messages; otherwise they use the
              approved template your admin picked.
            </p>
          )}
        </div>
      )}
      {msg.err && <div className="error">{msg.err}</div>}
      {msg.ok && <div className="success">{msg.ok}</div>}
    </div>
  );
}

export function StaffTemplateCard({ templates, current, live }: { templates: TemplateOption[]; current: string | null; live: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(current ?? "");
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const usable = templates.filter((t) => t.usable);
  const chosen = templates.find((t) => t.id === value);
  const suggested = templates.find((t) => t.name === "staff_follow_up_reminder");

  async function save(id: string) {
    setValue(id);
    setMsg({});
    try {
      await api("/api/settings", "PATCH", { staffTemplateId: id });
      setMsg({ ok: id ? "Template saved." : "Template removed." });
      router.refresh();
    } catch (e) {
      setMsg({ err: (e as Error).message });
    }
  }

  async function createSuggested() {
    setMsg({});
    try {
      const t = await api<{ id: string }>("/api/templates", "POST", {
        name: "staff_follow_up_reminder",
        category: "UTILITY",
        language: "en_US",
        headerType: "NONE",
        body: "Hi {{1}}, follow-up reminder: {{2}} with {{3}}, due {{4}}. Open it here: {{5}}",
        footer: "",
        buttons: [],
        submit: live,
      });
      await api("/api/settings", "PATCH", { staffTemplateId: t.id });
      setValue(t.id);
      setMsg({ ok: live ? "Template created and sent to WhatsApp for approval. Approval usually takes minutes to a few hours." : "Template draft created. Submit it from Templates once WhatsApp is connected." });
      router.refresh();
    } catch (e) {
      setMsg({ err: (e as Error).message });
    }
  }

  return (
    <div className="card stack">
      <div>
        <h2 style={{ margin: 0 }}>Staff reminders on WhatsApp</h2>
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          Team members can get their follow-up reminders on WhatsApp from this workspace&apos;s number. WhatsApp only allows a normal message within 24 hours of
          their last message to you; at other times it needs an approved template. Template messages are charged by Meta as utility conversations.
        </p>
      </div>
      <div className="grid2">
        <label className="field">
          Reminder template
          <select className="select" value={value} onChange={(e) => save(e.target.value)}>
            <option value="">None (only within the 24-hour window)</option>
            {usable.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.status.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          Variables filled in
          <div className="small muted" style={{ lineHeight: 1.6 }}>
            <span className="mono">{"{{1}}"}</span> first name · <span className="mono">{"{{2}}"}</span> follow-up · <span className="mono">{"{{3}}"}</span> customer ·{" "}
            <span className="mono">{"{{4}}"}</span> due time · <span className="mono">{"{{5}}"}</span> link
          </div>
        </div>
      </div>
      {chosen && (
        <div className="tpl-preview">
          <div className="row" style={{ marginBottom: 6 }}>
            <span className={`badge ${chosen.status === "APPROVED" ? "green" : "amber"}`}>{chosen.status === "APPROVED" ? "Approved" : chosen.status.toLowerCase()}</span>
            {chosen.category !== "UTILITY" && <span className="badge">Tip: use the Utility category</span>}
          </div>
          <div className="small">{chosen.body}</div>
          {chosen.status !== "APPROVED" && <div className="small muted" style={{ marginTop: 6 }}>Reminders outside the 24-hour window start once WhatsApp approves it.</div>}
        </div>
      )}
      {!suggested && (
        <div>
          <button type="button" className="btn btn-sm" onClick={createSuggested}>
            {Icon.plus} Create the suggested template
          </button>
        </div>
      )}
      {msg.err && <div className="error">{msg.err}</div>}
      {msg.ok && <div className="success">{msg.ok}</div>}
    </div>
  );
}
