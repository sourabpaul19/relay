"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { fmtDateTime } from "@/lib/util";
import { ApptForm, ApptMenu, NoteLine, ReminderLine, StatusBadge, isActive, useApptActions, type Appt, type ApptNote, type ApptSettings } from "./AppointmentParts";

/** "Appointments" section of the chat's side panel. */
export default function ContactAppointments({
  contactId,
  phone,
  name,
  appointments,
  settings,
  members,
  me,
  sandbox,
  onChange,
}: {
  contactId: string;
  phone: string;
  name: string;
  appointments: Appt[];
  settings: ApptSettings;
  members: { id: string; name: string }[];
  me: string;
  sandbox: boolean;
  onChange: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState("");
  const [note, setNote] = useState<ApptNote | null>(null);
  const changed = (n?: ApptNote) => {
    setNote(n ?? null);
    onChange();
  };
  const actions = useApptActions(changed);
  const now = Date.now();
  const upcoming = appointments.filter((a) => new Date(a.startsAt).getTime() + a.durationMin * 60_000 > now && a.status !== "cancelled");
  const earlier = appointments.filter((a) => !upcoming.includes(a)).slice(0, 3);

  // Sandbox only: answer the reminder as the customer would, by tapping a button.
  async function tap(a: Appt, action: "confirm" | "reschedule") {
    await api("/api/simulate", "POST", { phone, name, text: action === "confirm" ? "Confirm ✅" : "Reschedule", buttonPayload: `appt:${action}:${a.id}` });
    onChange();
  }

  const card = (a: Appt) => (
    <div key={a.id} className={`appt-card s-${a.status}`}>
      {editing === a.id ? (
        <ApptForm
          contactId={contactId}
          members={members}
          me={me}
          settings={settings}
          initial={a}
          compact
          onCancel={() => setEditing("")}
          onDone={(n) => {
            setEditing("");
            changed(n);
          }}
        />
      ) : (
        <>
          <div className="appt-top">
            <b>{a.title}</b>
            <StatusBadge status={a.status} />
          </div>
          <small className="muted" suppressHydrationWarning>
            {fmtDateTime(a.startsAt)} · {a.durationMin} min{a.staff ? ` · ${a.staff.name}` : ""}
          </small>
          {a.location && <small className="faint">📍 {a.location}</small>}
          {a.notes && <small className="appt-notes">{a.notes}</small>}
          <ReminderLine a={a} settings={settings} />
          {sandbox && isActive(a) && a.lastRemindedAt && (
            <div className="appt-sim">
              <span className="faint small">Sandbox: reply as the customer</span>
              <button className="btn btn-sm" onClick={() => tap(a, "confirm")}>Confirm ✅</button>
              <button className="btn btn-sm" onClick={() => tap(a, "reschedule")}>Reschedule</button>
            </div>
          )}
          <ApptMenu a={a} actions={actions} onEdit={() => setEditing(a.id)} />
          {actions.msg?.id === a.id && <small className={actions.msg.ok ? "ok-text" : "error small"}>{actions.msg.text}</small>}
        </>
      )}
    </div>
  );

  return (
    <section>
      <h3 className="row" style={{ justifyContent: "space-between" }}>
        Appointments
        {!adding && (
          <button className="btn btn-sm btn-ghost" onClick={() => setAdding(true)}>+ Book</button>
        )}
      </h3>
      <NoteLine note={note} />
      {upcoming.map(card)}
      {!upcoming.length && !adding && (
        <p className="faint small" style={{ margin: 0 }}>
          No upcoming appointment.{" "}
          {settings.on && "The customer gets a WhatsApp reminder before each one."}
        </p>
      )}
      {adding && (
        <ApptForm
          contactId={contactId}
          members={members}
          me={me}
          settings={settings}
          onCancel={() => setAdding(false)}
          onDone={(n) => {
            setAdding(false);
            changed(n);
          }}
        />
      )}
      {earlier.length > 0 && (
        <details className="appt-earlier">
          <summary className="faint small">Earlier ({earlier.length})</summary>
          {earlier.map(card)}
        </details>
      )}
    </section>
  );
}
