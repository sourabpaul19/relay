"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { fmtDateTime } from "@/lib/util";
import { defaultStart, localInput } from "./AppointmentParts";
import ContactPicker, { type ContactOpt } from "./ContactPicker";
import { Icon } from "./Icons";

type T = {
  id: string;
  title: string;
  dueAt: string;
  done: boolean;
  contactId: string;
  contactName: string;
  assignee: string | null;
  assigneeId: string | null;
};
type Member = { id: string; name: string };

export default function Tasks({ tasks: all, me, members, contacts }: { tasks: T[]; me: string; members: Member[]; contacts: ContactOpt[] }) {
  const router = useRouter();
  const [who, setWho] = useState<"all" | "mine">("all");
  const [view, setView] = useState<string>("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState("");
  const [deleting, setDeleting] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const tasks = all.filter(
    (t) => (who === "all" || t.assigneeId === me) && (!q || (t.title + " " + t.contactName).toLowerCase().includes(q.toLowerCase()))
  );
  const now = Date.now();
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const groups: [string, T[]][] = [
    ["Overdue", tasks.filter((t) => !t.done && new Date(t.dueAt).getTime() < now)],
    ["Today", tasks.filter((t) => !t.done && new Date(t.dueAt).getTime() >= now && new Date(t.dueAt) <= endOfToday)],
    ["Upcoming", tasks.filter((t) => !t.done && new Date(t.dueAt) > endOfToday)],
    ["Done (last 7 days)", tasks.filter((t) => t.done)],
  ];

  async function run(t: T, f: () => Promise<unknown>) {
    setErr("");
    setBusy(t.id);
    try {
      await f();
      setDeleting("");
      router.refresh();
    } catch (e) {
      setErr(`“${t.title}” wasn't changed. ${(e as Error).message}`);
    } finally {
      setBusy("");
    }
  }
  const toggle = (t: T) => run(t, () => api(`/api/tasks/${t.id}`, "PATCH", { done: !t.done }));
  const remove = (t: T) => run(t, () => api(`/api/tasks/${t.id}`, "DELETE"));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Follow-ups</h1>
          <p className="muted">Reminders to get back to a customer. Add them here or from a chat&apos;s side panel.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          {Icon.plus} Add follow-up
        </button>
      </div>
      <div className="toolbar">
        <div className="input-icon">
          {Icon.search}
          <input className="input" placeholder="Search follow-ups or contacts" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search follow-ups" />
        </div>
        <div className="seg">
          <button className={who === "all" ? "active" : ""} onClick={() => setWho("all")}>Everyone</button>
          <button className={who === "mine" ? "active" : ""} onClick={() => setWho("mine")}>Mine</button>
        </div>
        <div className="seg">
          <button className={!view ? "active" : ""} onClick={() => setView("")}>All</button>
          {groups.map(([label, items]) => (
            <button key={label} className={view === label ? "active" : ""} onClick={() => setView(label)}>
              {label.replace(" (last 7 days)", "")} <span className="faint">{items.length}</span>
            </button>
          ))}
        </div>
      </div>
      {err && <div className="error" role="alert" style={{ marginBottom: 12 }}>{err}</div>}
      {tasks.length === 0 && <div className="card empty">{all.length ? "No follow-ups match." : "No follow-ups yet."}</div>}
      {groups.map(([label, items]) =>
        items.length && (!view || view === label) ? (
          <div key={label} className="card">
            <h2 className={label === "Overdue" ? "overdue" : ""}>
              {label} <span className="badge">{items.length}</span>
            </h2>
            <div className="stack" style={{ gap: 8 }}>
              {items.map((t) =>
                editing === t.id ? (
                  <TaskForm
                    key={t.id}
                    initial={t}
                    members={members}
                    me={me}
                    onCancel={() => setEditing("")}
                    onDone={() => {
                      setEditing("");
                      router.refresh();
                    }}
                  />
                ) : (
                <div key={t.id} className={`task follow-up ${t.done ? "done" : ""}`} style={{ alignItems: "center" }}>
                  <input type="checkbox" checked={t.done} disabled={busy === t.id} aria-label={`Done: ${t.title}`} onChange={() => toggle(t)} />
                  <span className="follow-up-title">
                    {t.title} · <Link href={`/inbox?c=${t.contactId}`}>{t.contactName}</Link>
                  </span>
                  <span className={`small ${label === "Overdue" ? "overdue" : "faint"}`} suppressHydrationWarning>
                    {fmtDateTime(t.dueAt)}
                  </span>
                  {t.assignee && <span className="badge">{t.assignee}</span>}
                  {deleting === t.id ? (
                    <>
                      <button className="btn btn-sm danger-text" disabled={busy === t.id} onClick={() => remove(t)}>Delete</button>
                      <button className="btn btn-sm btn-ghost" onClick={() => setDeleting("")}>Keep</button>
                    </>
                  ) : (
                    <>
                      {!t.done && <button className="btn btn-sm btn-ghost" onClick={() => setEditing(t.id)} aria-label={`Edit ${t.title}`}>Edit</button>}
                      <button className="btn btn-sm btn-ghost" onClick={() => setDeleting(t.id)} aria-label={`Delete ${t.title}`}>×</button>
                    </>
                  )}
                </div>
                )
              )}
            </div>
          </div>
        ) : null
      )}
      {adding && (
        <AddModal
          contacts={contacts}
          members={members}
          me={me}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function AddModal({ contacts, members, me, onClose, onDone }: { contacts: ContactOpt[]; members: Member[]; me: string; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<ContactOpt | null>(null);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal stack" role="dialog" aria-modal="true" aria-label="Add a follow-up" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2>Add a follow-up</h2>
          <p className="muted small">Only your team sees this. The person you choose is reminded when it&apos;s due.</p>
        </div>
        <ContactPicker contacts={contacts} picked={picked} onPick={setPicked} />
        {picked ? (
          <TaskForm contactId={picked.id} members={members} me={me} onCancel={onClose} onDone={onDone} />
        ) : (
          <div><button type="button" className="btn btn-sm" onClick={onClose}>Close</button></div>
        )}
      </div>
    </div>
  );
}

/** Add a follow-up (contactId) or change one (initial): what, when and who. */
function TaskForm({ contactId, initial, members, me, onCancel, onDone }: { contactId?: string; initial?: T; members: Member[]; me: string; onCancel: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [due, setDue] = useState(initial ? localInput(new Date(initial.dueAt)) : defaultStart());
  const [who, setWho] = useState(initial ? (initial.assigneeId ?? "") : me);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      // Unchanged time: leave it out, so a title fix doesn't send the reminder again.
      const same = initial && due === localInput(new Date(initial.dueAt));
      const body = { title, assigneeId: who, ...(same ? {} : { dueAt: new Date(due).toISOString() }) };
      if (initial) await api(`/api/tasks/${initial.id}`, "PATCH", body);
      else await api("/api/tasks", "POST", { contactId, ...body });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="stack appt-form" style={{ gap: 6 }} onSubmit={submit}>
      <input className="input" autoFocus placeholder="e.g. Send price quote" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Follow-up" required />
      <input className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due" required />
      <div className="row">
        <select className="select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who should follow up">
          <option value="">Remind: the customer&apos;s owner</option>
          {initial?.assigneeId && !members.some((m) => m.id === initial.assigneeId) && <option value={initial.assigneeId}>Remind: {initial.assignee} (left the team)</option>}
          {members.map((m) => (
            <option key={m.id} value={m.id}>Remind: {m.id === me ? `${m.name} (you)` : m.name}</option>
          ))}
        </select>
        <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>
        <button className="btn btn-sm btn-primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save" : "Add"}</button>
      </div>
      {err && <div className="error small">{err}</div>}
    </form>
  );
}
