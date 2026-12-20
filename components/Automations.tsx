"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { EmojiButton } from "./EmojiPicker";

type A = {
  id: string;
  name: string;
  trigger: string;
  keywords: string;
  matchType: string;
  replyText: string;
  addTag: string;
  stageId: string | null;
  assignToId: string | null;
  followUpHours: number | null;
  followUpTitle: string;
  enabled: boolean;
  runs: number;
};
type Opt = { id: string; name: string };

const TRIGGER_LABEL: Record<string, string> = {
  first_message: "First message from a new contact",
  keyword: "Message contains a keyword",
  away: "Message arrives outside business hours",
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const blank: Omit<A, "id" | "runs" | "enabled"> = {
  name: "",
  trigger: "keyword",
  keywords: "",
  matchType: "contains",
  replyText: "",
  addTag: "",
  stageId: null,
  assignToId: null,
  followUpHours: null,
  followUpTitle: "",
};

const FOLLOW_UP_OPTIONS: [number, string][] = [
  [1, "1 hour"],
  [4, "4 hours"],
  [24, "1 day"],
  [48, "2 days"],
  [72, "3 days"],
  [168, "1 week"],
];
const followUpLabel = (h: number) => FOLLOW_UP_OPTIONS.find(([v]) => v === h)?.[1] ?? `${h} hours`;

export default function Automations(props: {
  canEdit: boolean;
  automations: A[];
  stages: Opt[];
  members: Opt[];
  hours: { timezone: string; start: number; end: number; days: string };
}) {
  const { canEdit, automations, stages, members, hours } = props;
  const router = useRouter();
  const [editing, setEditing] = useState<(typeof blank & { id?: string }) | null>(null);
  const [err, setErr] = useState("");
  const replyRef = useRef<HTMLTextAreaElement>(null);

  async function save() {
    if (!editing) return;
    setErr("");
    try {
      const { id, ...data } = editing;
      if (id) await api(`/api/automations/${id}`, "PATCH", data);
      else await api("/api/automations", "POST", data);
      setEditing(null);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function toggle(a: A) {
    await api(`/api/automations/${a.id}`, "PATCH", { enabled: !a.enabled });
    router.refresh();
  }

  async function remove(a: A) {
    if (!confirm(`Delete automation "${a.name}"?`)) return;
    await api(`/api/automations/${a.id}`, "DELETE");
    router.refresh();
  }

  const set = (k: keyof typeof blank, v: string | number | null) => setEditing((e) => (e ? { ...e, [k]: v } : e));
  const nameOf = (list: Opt[], id: string | null) => list.find((x) => x.id === id)?.name;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Automations</h1>
          <p className="muted">
            Auto-reply, tag, move and assign leads the moment a WhatsApp message arrives. Business hours:{" "}
            {hours.days.split(",").filter(Boolean).map((d) => DAYS[Number(d)]).join(", ")} {hours.start}:00 to {hours.end}:00 (
            {hours.timezone}). <Link href="/settings">Change</Link>
          </p>
        </div>
        <span className="spacer" />
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setEditing({ ...blank })}>
            New automation
          </button>
        )}
      </div>

      {editing && (
        <div className="card stack" style={{ marginBottom: 16 }}>
          <h2>{editing.id ? "Edit automation" : "New automation"}</h2>
          <div className="grid2">
            <label className="field">
              Name
              <input className="input" value={editing.name} onChange={(e) => set("name", e.target.value)} placeholder="Price enquiry" />
            </label>
            <label className="field">
              When
              <select className="select" value={editing.trigger} onChange={(e) => set("trigger", e.target.value)}>
                {Object.entries(TRIGGER_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          {editing.trigger === "keyword" && (
            <div className="grid2">
              <label className="field">
                Keywords (comma separated)
                <input className="input" value={editing.keywords} onChange={(e) => set("keywords", e.target.value)} placeholder="price, cost, rates" />
              </label>
              <label className="field">
                Match
                <select className="select" value={editing.matchType} onChange={(e) => set("matchType", e.target.value)}>
                  <option value="contains">Message contains the keyword</option>
                  <option value="exact">Message is exactly the keyword</option>
                </select>
              </label>
            </div>
          )}
          <label className="field">
            Reply with (optional). Placeholders: {"{{first_name}}"}, {"{{name}}"}, {"{{business}}"}
            <span className="with-emoji">
              <textarea ref={replyRef} className="textarea" value={editing.replyText} onChange={(e) => set("replyText", e.target.value)} style={{ paddingRight: 44 }} />
              <EmojiButton className="emoji-trigger-wrap" fieldRef={replyRef} value={editing.replyText} onChange={(v) => set("replyText", v)} placement="down right" />
            </span>
          </label>
          <div className="grid3">
            <label className="field">
              Add tag
              <input className="input" value={editing.addTag} onChange={(e) => set("addTag", e.target.value)} placeholder="hot-lead" />
            </label>
            <label className="field">
              Move to stage
              <select className="select" value={editing.stageId ?? ""} onChange={(e) => set("stageId", e.target.value || null)}>
                <option value="">Don&apos;t move</option>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="field">
              Assign to
              <select className="select" value={editing.assignToId ?? ""} onChange={(e) => set("assignToId", e.target.value || null)}>
                <option value="">Don&apos;t change</option>
                <option value="round_robin">Round-robin (spread evenly across the team)</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className="field">
              Create a follow-up reminder
              <select
                className="select"
                value={editing.followUpHours ?? ""}
                onChange={(e) => set("followUpHours", e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">No follow-up</option>
                {FOLLOW_UP_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>In {l}</option>
                ))}
              </select>
            </label>
            {editing.followUpHours ? (
              <label className="field">
                Follow-up title
                <input
                  className="input"
                  value={editing.followUpTitle}
                  onChange={(e) => set("followUpTitle", e.target.value)}
                  placeholder="Follow up with {{first_name}}"
                />
                <span className="faint small">Goes to the contact&apos;s owner, who gets a reminder when it&apos;s due.</span>
              </label>
            ) : null}
          </div>
          {err && <div className="error">{err}</div>}
          <div className="row">
            <span className="muted small">
              Order of firing: welcome (new contacts) → first matching keyword → away message (if no keyword matched; max once per 12h).
            </span>
            <span className="spacer" />
            <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={save}>Save</button>
          </div>
        </div>
      )}

      {automations.length === 0 && <div className="card empty">No automations yet.</div>}
      <div className="stack">
        {automations.map((a) => (
          <div key={a.id} className="card" style={{ margin: 0, opacity: a.enabled ? 1 : 0.6 }}>
            <div className="row">
              <b>⚡ {a.name}</b>
              <span className={`badge ${a.enabled ? "green" : ""}`}>{a.enabled ? "On" : "Off"}</span>
              <span className="faint small">ran {a.runs}×</span>
              <span className="spacer" />
              {canEdit && (
                <>
                  <button className="btn btn-sm" onClick={() => toggle(a)}>{a.enabled ? "Turn off" : "Turn on"}</button>
                  <button className="btn btn-sm" onClick={() => setEditing({ ...a })}>Edit</button>
                  <button className="btn btn-sm btn-ghost btn-danger" onClick={() => remove(a)}>Delete</button>
                </>
              )}
            </div>
            <div className="small" style={{ marginTop: 8 }}>
              <span className="muted">When:</span> {TRIGGER_LABEL[a.trigger]}
              {a.trigger === "keyword" && (
                <> ({a.matchType === "exact" ? "exactly" : "contains"} {a.keywords.split(",").map((k) => k.trim()).filter(Boolean).map((k) => <span key={k} className="chip" style={{ marginLeft: 4 }}>{k}</span>)})</>
              )}
            </div>
            <div className="small" style={{ marginTop: 4 }}>
              <span className="muted">Then:</span>{" "}
              {[
                a.replyText && "send auto-reply",
                a.addTag && `tag “${a.addTag}”`,
                a.stageId && `move to ${nameOf(stages, a.stageId) ?? "stage"}`,
                a.assignToId && (a.assignToId === "round_robin" ? "assign round-robin" : `assign to ${nameOf(members, a.assignToId) ?? "teammate"}`),
                a.followUpHours && `follow up in ${followUpLabel(a.followUpHours)}`,
              ]
                .filter(Boolean)
                .join(", ")}
            </div>
            {a.replyText && <div className="tpl-preview" style={{ marginTop: 8 }}>{a.replyText}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
