"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { fmtAgo, fmtDateTime } from "@/lib/util";
import { Icon } from "./Icons";

export type Appt = {
  id: string;
  title: string;
  startsAt: string;
  durationMin: number;
  location: string;
  notes: string;
  status: string;
  remindersDone: string;
  lastRemindedAt: string | null;
  reminderError: string;
  staffId: string | null;
  contactId: string;
  contact: { id: string; name: string; phone: string; optedOut: boolean };
  staff: { id: string; name: string } | null;
};
export type ApptSettings = { on: boolean; offsets: number[] };
type Member = { id: string; name: string };

export const STATUS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: "Scheduled", cls: "blue" },
  confirmed: { label: "Confirmed", cls: "green" },
  reschedule: { label: "Wants new time", cls: "amber" },
  cancelled: { label: "Cancelled", cls: "" },
  completed: { label: "Done", cls: "violet" },
  no_show: { label: "No-show", cls: "red" },
};

export const isActive = (a: Pick<Appt, "status">) => a.status === "scheduled" || a.status === "confirmed";

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, cls: "" };
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

/** The next automatic WhatsApp reminder for an appointment, if one is still to come. */
export function nextReminder(a: Pick<Appt, "startsAt" | "remindersDone" | "status">, s: ApptSettings, now = Date.now()) {
  if (!s.on || !isActive(a)) return null;
  const done = new Set(a.remindersDone.split(",").filter(Boolean).map(Number));
  const start = new Date(a.startsAt).getTime();
  const times = s.offsets.filter((o) => !done.has(o)).map((o) => start - o * 60_000).filter((t) => t > now);
  return times.length ? new Date(Math.min(...times)) : null;
}

/** One line on what happened / will happen with the WhatsApp reminder. */
export function ReminderLine({ a, settings }: { a: Appt; settings: ApptSettings }) {
  if (!isActive(a)) return null;
  const next = nextReminder(a, settings);
  if (a.contact.optedOut) return <small className="appt-rem warn">{Icon.whatsapp} Customer opted out of WhatsApp: no reminders</small>;
  return (
    <>
      {a.reminderError && (
        <small className="appt-rem warn" title={a.reminderError}>
          {Icon.whatsapp} Reminder not sent: {a.reminderError}
        </small>
      )}
      {a.lastRemindedAt && !a.reminderError && (
        <small className="appt-rem ok" suppressHydrationWarning>
          {Icon.whatsapp} Reminder sent {fmtAgo(a.lastRemindedAt)}
          {a.status === "confirmed" ? " · customer confirmed" : " · waiting for reply"}
        </small>
      )}
      {next ? (
        <small className="appt-rem" suppressHydrationWarning>
          {Icon.clock} Next WhatsApp reminder {fmtDateTime(next)}
        </small>
      ) : (
        !a.lastRemindedAt &&
        !a.reminderError && <small className="appt-rem">{Icon.clock} {settings.on ? "No automatic reminder left (booked too close)" : "Automatic reminders are off"}</small>
      )}
    </>
  );
}

function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function defaultStart() {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  d.setHours(11, 0, 0, 0);
  return localInput(d);
}

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const durLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

/** Book or edit an appointment. */
export function ApptForm({
  contactId,
  members,
  me,
  initial,
  onDone,
  onCancel,
  compact,
}: {
  contactId: string;
  members: Member[];
  me: string;
  initial?: Appt;
  onDone: () => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [start, setStart] = useState(initial ? localInput(new Date(initial.startsAt)) : defaultStart());
  const [dur, setDur] = useState(initial?.durationMin ?? 30);
  const [location, setLocation] = useState(initial?.location ?? "");
  const [staffId, setStaffId] = useState(initial ? (initial.staffId ?? "") : me);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const body = { title, startsAt: new Date(start).toISOString(), durationMin: dur, location, staffId };
      if (initial) await api(`/api/appointments/${initial.id}`, "PATCH", body);
      else await api("/api/appointments", "POST", { contactId, ...body });
      if (!initial) {
        setTitle("");
        setLocation("");
        setStart(defaultStart());
      }
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`stack appt-form ${compact ? "compact" : ""}`} style={{ gap: 6 }} onSubmit={submit}>
      <input className="input" placeholder="e.g. Cake tasting, Site visit" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Appointment for" required />
      <div className="row">
        <input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Date and time" required />
        <select className="select" value={dur} onChange={(e) => setDur(Number(e.target.value))} aria-label="Duration" style={{ width: 104 }}>
          {[...new Set([...DURATIONS, dur])].sort((a, b) => a - b).map((m) => (
            <option key={m} value={m}>{durLabel(m)}</option>
          ))}
        </select>
      </div>
      <input className="input" placeholder="Location or link (optional)" value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Location" />
      <div className="row">
        <select className="select" value={staffId} onChange={(e) => setStaffId(e.target.value)} aria-label="With">
          <option value="">With: anyone</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>With: {m.id === me ? `${m.name} (you)` : m.name}</option>
          ))}
        </select>
        {onCancel && (
          <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>
        )}
        <button className="btn btn-sm btn-primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save" : "Book"}</button>
      </div>
      {err && <div className="error small">{err}</div>}
    </form>
  );
}

/** Actions shared by the chat panel and the Appointments page. */
export function useApptActions(onChange: () => void) {
  const [msg, setMsg] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState("");
  async function run(id: string, key: string, f: () => Promise<unknown>, okText = "") {
    setBusy(id + key);
    setMsg(null);
    try {
      await f();
      if (okText) setMsg({ id, text: okText, ok: true });
      onChange();
    } catch (e) {
      setMsg({ id, text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }
  return {
    msg,
    busy,
    setStatus: (a: Appt, status: string) => run(a.id, status, () => api(`/api/appointments/${a.id}`, "PATCH", { status })),
    remind: (a: Appt) =>
      run(
        a.id,
        "remind",
        async () => {
          const r = await api<{ how: string }>(`/api/appointments/${a.id}/remind`, "POST");
          return r;
        },
        "Reminder sent on WhatsApp."
      ),
    remove: (a: Appt) => run(a.id, "delete", () => api(`/api/appointments/${a.id}`, "DELETE")),
  };
}

export function ApptMenu({
  a,
  actions,
  onEdit,
}: {
  a: Appt;
  actions: ReturnType<typeof useApptActions>;
  onEdit: () => void;
}) {
  const past = new Date(a.startsAt).getTime() < Date.now();
  const b = (key: string) => actions.busy === a.id + key;
  return (
    <div className="appt-actions">
      {isActive(a) && !past && (
        <button className="btn btn-sm" onClick={() => actions.remind(a)} disabled={b("remind")} title="Send the WhatsApp reminder now">
          {Icon.whatsapp} {b("remind") ? "Sending…" : "Remind now"}
        </button>
      )}
      {a.status !== "completed" && a.status !== "cancelled" && (
        <button className="btn btn-sm btn-ghost" onClick={onEdit}>{a.status === "reschedule" ? "Pick new time" : "Edit"}</button>
      )}
      {past && isActive(a) && (
        <>
          <button className="btn btn-sm btn-ghost" onClick={() => actions.setStatus(a, "completed")}>Done</button>
          <button className="btn btn-sm btn-ghost" onClick={() => actions.setStatus(a, "no_show")}>No-show</button>
        </>
      )}
      {!past && a.status !== "cancelled" && a.status !== "completed" && (
        <button className="btn btn-sm btn-ghost danger-text" onClick={() => actions.setStatus(a, "cancelled")}>Cancel</button>
      )}
      {(a.status === "cancelled" || a.status === "completed" || a.status === "no_show") && (
        <button className="btn btn-sm btn-ghost" onClick={() => actions.remove(a)} aria-label="Delete appointment">Delete</button>
      )}
    </div>
  );
}
