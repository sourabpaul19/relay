"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fmtPhone } from "@/lib/util";
import { Icon } from "./Icons";
import { ApptForm, ApptMenu, ReminderLine, StatusBadge, isActive, useApptActions, type Appt, type ApptSettings } from "./AppointmentParts";

type Member = { id: string; name: string };
type ContactOpt = { id: string; name: string; phone: string };

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function dayLabel(d: Date) {
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400000);
  const yesterday = new Date(Date.now() - 86400000);
  const base = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  if (dayKey(d) === dayKey(today)) return `Today · ${base}`;
  if (dayKey(d) === dayKey(tomorrow)) return `Tomorrow · ${base}`;
  if (dayKey(d) === dayKey(yesterday)) return `Yesterday · ${base}`;
  return base;
}
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export default function Appointments({
  appointments: all,
  members,
  contacts,
  me,
  settings,
}: {
  appointments: Appt[];
  members: Member[];
  contacts: ContactOpt[];
  me: string;
  settings: ApptSettings;
  timezone: string;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();
  const actions = useApptActions(refresh);
  const [view, setView] = useState<"upcoming" | "attention" | "past">("upcoming");
  const [who, setWho] = useState<"all" | "mine">("all");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState("");
  const [booking, setBooking] = useState(false);

  const now = Date.now();
  const isPast = (a: Appt) => new Date(a.startsAt).getTime() + a.durationMin * 60_000 < now;
  const needsAttention = (a: Appt) => a.status === "reschedule" || (!!a.reminderError && isActive(a) && !isPast(a)) || (isPast(a) && isActive(a));

  const base = all.filter(
    (a) =>
      (who === "all" || a.staffId === me) &&
      (!q || `${a.title} ${a.contact.name} ${a.contact.phone} ${a.location}`.toLowerCase().includes(q.toLowerCase()))
  );
  const lists = {
    upcoming: base.filter((a) => !isPast(a) && a.status !== "cancelled"),
    attention: base.filter(needsAttention),
    past: base.filter((a) => isPast(a) || a.status === "cancelled").reverse(),
  };
  const shown = lists[view];

  const stats = useMemo(() => {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const week = Date.now() + 7 * 86400000;
    const up = all.filter((a) => !isPast(a) && isActive(a));
    const thisWeek = up.filter((a) => new Date(a.startsAt).getTime() < week);
    return {
      today: up.filter((a) => new Date(a.startsAt) <= end).length,
      week: thisWeek.length,
      confirmed: thisWeek.filter((a) => a.status === "confirmed").length,
      reschedule: all.filter((a) => a.status === "reschedule").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);

  const groups: [string, Appt[]][] = [];
  for (const a of shown) {
    const d = new Date(a.startsAt);
    const label = dayLabel(d);
    const g = groups.find(([l]) => l === label);
    if (g) g[1].push(a);
    else groups.push([label, [a]]);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Appointments</h1>
          <p className="muted">
            {settings.on
              ? `Customers get a WhatsApp reminder ${settings.offsets.map((o) => offsetText(o)).join(" and ")} and can confirm with one tap.`
              : "Automatic WhatsApp reminders are off. Turn them on in Settings."}{" "}
            <Link href="/settings#appointments">Reminder settings</Link>
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setBooking(true)}>
          {Icon.plus} Book appointment
        </button>
      </div>

      <div className="tiles">
        <div className="card tile">
          <div className="tile-label">Today</div>
          <div className="tile-value">{stats.today}</div>
          <div className="tile-delta">appointments still to come</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Next 7 days</div>
          <div className="tile-value">{stats.week}</div>
          <div className="tile-delta">scheduled or confirmed</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Confirmed on WhatsApp</div>
          <div className="tile-value">{stats.week ? Math.round((stats.confirmed / stats.week) * 100) : 0}%</div>
          <div className="tile-delta">{stats.confirmed} of {stats.week} in the next 7 days</div>
        </div>
        <div className="card tile">
          <div className="tile-label">Want a new time</div>
          <div className={`tile-value ${stats.reschedule ? "warn-text" : ""}`}>{stats.reschedule}</div>
          <div className="tile-delta">tapped Reschedule</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="input-icon">
          {Icon.search}
          <input className="input" placeholder="Search customer, title or place" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search appointments" />
        </div>
        <div className="seg">
          <button className={who === "all" ? "active" : ""} onClick={() => setWho("all")}>Everyone</button>
          <button className={who === "mine" ? "active" : ""} onClick={() => setWho("mine")}>Mine</button>
        </div>
        <div className="seg">
          <button className={view === "upcoming" ? "active" : ""} onClick={() => setView("upcoming")}>
            Upcoming <span className="faint">{lists.upcoming.length}</span>
          </button>
          <button className={view === "attention" ? "active" : ""} onClick={() => setView("attention")}>
            Needs attention <span className={lists.attention.length ? "warn-text" : "faint"}>{lists.attention.length}</span>
          </button>
          <button className={view === "past" ? "active" : ""} onClick={() => setView("past")}>
            Past & cancelled <span className="faint">{lists.past.length}</span>
          </button>
        </div>
      </div>

      {!shown.length && (
        <div className="card empty">
          {view === "upcoming"
            ? all.length
              ? "No upcoming appointments match."
              : "No appointments yet. Book one here or from a chat's side panel."
            : view === "attention"
              ? "Nothing needs attention. 🎉"
              : "Nothing here yet."}
        </div>
      )}

      {groups.map(([label, items]) => (
        <div key={label} className="card appt-day">
          <h2>
            {label} <span className="badge">{items.length}</span>
          </h2>
          <div className="appt-rows">
            {items.map((a) =>
              editing === a.id ? (
                <div key={a.id} className="appt-row editing">
                  <ApptForm
                    contactId={a.contactId}
                    members={members}
                    me={me}
                    initial={a}
                    onCancel={() => setEditing("")}
                    onDone={() => {
                      setEditing("");
                      refresh();
                    }}
                  />
                </div>
              ) : (
                <div key={a.id} className={`appt-row s-${a.status}`}>
                  <div className="appt-time" suppressHydrationWarning>
                    <b>{time(a.startsAt)}</b>
                    <span className="faint small">{a.durationMin} min</span>
                  </div>
                  <div className="appt-main">
                    <div className="appt-top">
                      <b>{a.title}</b>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="small muted">
                      <Link href={`/inbox?c=${a.contactId}`}>{a.contact.name || fmtPhone(a.contact.phone)}</Link>
                      {a.staff && <> · with {a.staff.name}</>}
                      {a.location && <> · 📍 {a.location}</>}
                    </div>
                    <ReminderLine a={a} settings={settings} />
                    {actions.msg?.id === a.id && <small className={actions.msg.ok ? "ok-text" : "error small"}>{actions.msg.text}</small>}
                  </div>
                  <ApptMenu a={a} actions={actions} onEdit={() => setEditing(a.id)} />
                </div>
              )
            )}
          </div>
        </div>
      ))}

      {booking && <BookModal contacts={contacts} members={members} me={me} onClose={() => setBooking(false)} onDone={() => { setBooking(false); refresh(); }} />}
    </div>
  );
}

function offsetText(min: number) {
  if (min % 1440 === 0) return min === 1440 ? "1 day before" : `${min / 1440} days before`;
  if (min % 60 === 0) return min === 60 ? "1 hour before" : `${min / 60} hours before`;
  return `${min} minutes before`;
}

function BookModal({
  contacts,
  members,
  me,
  onClose,
  onDone,
}: {
  contacts: ContactOpt[];
  members: Member[];
  me: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<ContactOpt | null>(null);
  const matches = contacts
    .filter((c) => !q || `${c.name} ${c.phone}`.toLowerCase().includes(q.toLowerCase().replace(/[\s+]/g, "")) || c.name.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 8);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2>Book an appointment</h2>
          <p className="muted small">The customer gets a WhatsApp reminder before it, with Confirm and Reschedule buttons.</p>
        </div>
        {picked ? (
          <div className="row appt-picked">
            <span className="avatar-sm">{(picked.name || "#").slice(0, 1).toUpperCase()}</span>
            <b>{picked.name || fmtPhone(picked.phone)}</b>
            <span className="faint small">{fmtPhone(picked.phone)}</span>
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost" onClick={() => setPicked(null)}>Change</button>
          </div>
        ) : (
          <div className="stack" style={{ gap: 6 }}>
            <input className="input" autoFocus placeholder="Search a customer by name or number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Customer" />
            <div className="appt-pick-list">
              {matches.map((c) => (
                <button key={c.id} type="button" onClick={() => setPicked(c)}>
                  <b>{c.name || fmtPhone(c.phone)}</b>
                  <span className="faint small">{fmtPhone(c.phone)}</span>
                </button>
              ))}
              {!matches.length && <span className="faint small">No customer found. Customers appear here once they message you or are added in Contacts.</span>}
            </div>
          </div>
        )}
        {picked && <ApptForm contactId={picked.id} members={members} me={me} onCancel={onClose} onDone={onDone} />}
      </div>
    </div>
  );
}
