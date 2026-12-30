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
/** updates: "Tell the customer on WhatsApp" starts ticked. */
export type ApptSettings = { on: boolean; offsets: number[]; updates: boolean };
/** What happened after saving, shown by the page because the form or card may be gone. */
export type ApptNote = { ok: boolean; text: string };
type Saved = { customerMessage: { ok: boolean; error?: string } | null };

function noteFor(verb: string, r: Saved): ApptNote | undefined {
  if (!r.customerMessage) return undefined;
  return r.customerMessage.ok
    ? { ok: true, text: `Appointment ${verb}. The customer was told on WhatsApp.` }
    : { ok: false, text: `Appointment ${verb}, but the customer wasn't told: ${r.customerMessage.error}` };
}

export function NoteLine({ note }: { note?: ApptNote | null }) {
  return note ? <div className={note.ok ? "success" : "notice"} role="status" style={{ marginBottom: 12 }}>{note.text}</div> : null;
}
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
  const start = new Date(a.startsAt).getTime();
  const done = new Set(a.remindersDone.split(",").filter(Boolean).map(Number));
  // Its time has come but the scheduler hasn't run yet.
  const waiting = settings.on && start > Date.now() && settings.offsets.some((o) => !done.has(o) && start - o * 60_000 <= Date.now());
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
      ) : waiting ? (
        <small className="appt-rem">{Icon.clock} Reminder due, going out shortly</small>
      ) : (
        !a.lastRemindedAt &&
        !a.reminderError && <small className="appt-rem">{Icon.clock} {settings.on ? "No automatic reminder left (booked too close)" : "Automatic reminders are off"}</small>
      )}
    </>
  );
}

export function localInput(d: Date) {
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
  settings,
  initial,
  onDone,
  onCancel,
  compact,
}: {
  contactId: string;
  members: Member[];
  me: string;
  settings: ApptSettings;
  initial?: Appt;
  onDone: (note?: ApptNote) => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [start, setStart] = useState(initial ? localInput(new Date(initial.startsAt)) : defaultStart());
  const [dur, setDur] = useState(initial?.durationMin ?? 30);
  const [location, setLocation] = useState(initial?.location ?? "");
  const [staffId, setStaffId] = useState(initial ? (initial.staffId ?? "") : me);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [tell, setTell] = useState(settings.updates);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [clash, setClash] = useState(""); // that person is busy then
  const moved = !!initial && start !== localInput(new Date(initial.startsAt));

  async function save(allowOverlap: boolean) {
    setErr("");
    setClash("");
    setBusy(true);
    try {
      const body = {
        title,
        // Unchanged: keep the exact time, which the picker shows only to the minute.
        startsAt: initial && !moved ? initial.startsAt : new Date(start).toISOString(),
        durationMin: dur,
        location,
        notes,
        staffId,
        allowOverlap,
        notifyCustomer: tell && (!initial || moved),
      };
      const saved = initial
        ? await api<Saved>(`/api/appointments/${initial.id}`, "PATCH", body)
        : await api<Saved>("/api/appointments", "POST", { contactId, ...body });
      if (!initial) {
        setTitle("");
        setLocation("");
        setNotes("");
        setStart(defaultStart());
      }
      onDone(noteFor(initial ? "moved" : "booked", saved));
    } catch (e) {
      const { message, status } = e as Error & { status?: number };
      if (status === 409) setClash(message);
      else setErr(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`stack appt-form ${compact ? "compact" : ""}`} style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); save(false); }}>
      <input className="input" placeholder="e.g. Cake tasting, Site visit" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Appointment for" required />
      <div className="row">
        <input className="input" type="datetime-local" value={start} onChange={(e) => { setStart(e.target.value); setClash(""); }} aria-label="Date and time" required />
        <select className="select" value={dur} onChange={(e) => { setDur(Number(e.target.value)); setClash(""); }} aria-label="Duration" style={{ width: 104 }}>
          {[...new Set([...DURATIONS, dur])].sort((a, b) => a - b).map((m) => (
            <option key={m} value={m}>{durLabel(m)}</option>
          ))}
        </select>
      </div>
      <input className="input" placeholder="Location or link (optional)" value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Location" />
      <textarea className="textarea" rows={2} maxLength={1000} placeholder="Notes for your team (the customer doesn't see these)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notes for your team" />
      {(!initial || moved) && (
        <label className="row small">
          <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
          {initial ? "Tell the customer the new time on WhatsApp" : "Tell the customer on WhatsApp"}
        </label>
      )}
      <div className="row">
        <select className="select" value={staffId} onChange={(e) => { setStaffId(e.target.value); setClash(""); }} aria-label="With">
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
      {clash && (
        <div className="notice small" role="alert">
          {clash}{" "}
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => save(true)}>{initial ? "Save anyway" : "Book anyway"}</button>
        </div>
      )}
      {err && <div className="error small">{err}</div>}
    </form>
  );
}

/** Actions shared by the chat panel and the Appointments page. */
export function useApptActions(onChange: (note?: ApptNote) => void) {
  const [msg, setMsg] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState("");
  async function run(id: string, key: string, f: () => Promise<ApptNote | undefined | void>, okText = "") {
    setBusy(id + key);
    setMsg(null);
    try {
      const note = await f();
      if (okText) setMsg({ id, text: okText, ok: true });
      onChange(note ?? undefined);
    } catch (e) {
      setMsg({ id, text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }
  return {
    msg,
    busy,
    setStatus: (a: Appt, status: string) => run(a.id, status, () => api(`/api/appointments/${a.id}`, "PATCH", { status }).then(() => {})),
    cancel: (a: Appt, notifyCustomer: boolean) =>
      run(a.id, "cancelled", async () =>
        noteFor("cancelled", await api<Saved>(`/api/appointments/${a.id}`, "PATCH", { status: "cancelled", notifyCustomer }))
      ),
    remind: (a: Appt) =>
      run(
        a.id,
        "remind",
        async () => {
          await api(`/api/appointments/${a.id}/remind`, "POST");
        },
        "Reminder sent on WhatsApp."
      ),
    remove: (a: Appt) => run(a.id, "delete", () => api(`/api/appointments/${a.id}`, "DELETE").then(() => {})),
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
  const [asking, setAsking] = useState(false);
  const past = new Date(a.startsAt).getTime() < Date.now();
  const b = (key: string) => actions.busy === a.id + key;
  if (asking) {
    return (
      <div className="appt-actions" role="group" aria-label="Cancel this appointment">
        <button className="btn btn-sm danger-text" disabled={b("cancelled")} onClick={() => actions.cancel(a, true)}>
          {Icon.whatsapp} {b("cancelled") ? "Cancelling…" : "Cancel and tell customer"}
        </button>
        <button className="btn btn-sm btn-ghost danger-text" disabled={b("cancelled")} onClick={() => actions.cancel(a, false)}>Cancel without telling</button>
        <button className="btn btn-sm btn-ghost" onClick={() => setAsking(false)}>Keep it</button>
      </div>
    );
  }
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
        <button className="btn btn-sm btn-ghost danger-text" onClick={() => setAsking(true)}>Cancel</button>
      )}
      {(a.status === "cancelled" || a.status === "completed" || a.status === "no_show") && (
        <button className="btn btn-sm btn-ghost" onClick={() => actions.remove(a)} aria-label="Delete appointment">Delete</button>
      )}
    </div>
  );
}
