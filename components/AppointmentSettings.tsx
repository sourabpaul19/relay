"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Icon } from "./Icons";
import { Switch, type TemplateOption } from "./NotificationSettings";

const CHOICES = [
  { min: 2880, label: "2 days" },
  { min: 1440, label: "1 day" },
  { min: 240, label: "4 hours" },
  { min: 120, label: "2 hours" },
  { min: 60, label: "1 hour" },
  { min: 30, label: "30 min" },
];
const SUGGESTED = {
  name: "appointment_reminder",
  category: "UTILITY",
  language: "en_US",
  headerType: "NONE",
  body: "Hi {{1}}, this is a reminder of your {{2}} with {{3}} on {{4}}. Location: {{5}}. Please tap Confirm, or Reschedule if you can't make it.",
  footer: "",
  buttons: [
    { type: "QUICK_REPLY", text: "Confirm" },
    { type: "QUICK_REPLY", text: "Reschedule" },
  ],
};

const SUGGESTED_UPDATE = {
  name: "appointment_update",
  category: "UTILITY",
  language: "en_US",
  headerType: "NONE",
  body: "Hi {{1}}, your {{2}} with {{3}} is {{4}}. Reply to this message if you have any questions.",
  footer: "",
  buttons: [],
};

/** Settings → Appointment reminders (admins). */
export function AppointmentRemindersCard({
  on: initialOn,
  offsets: initialOffsets,
  templates,
  current,
  updates: initialUpdates,
  updateTemplate,
  live,
}: {
  on: boolean;
  offsets: number[];
  templates: TemplateOption[];
  current: string | null;
  updates: boolean;
  updateTemplate: string | null;
  live: boolean;
}) {
  const router = useRouter();
  const [on, setOn] = useState(initialOn);
  const [offsets, setOffsets] = useState(initialOffsets);
  const [tpl, setTpl] = useState(current ?? "");
  const [updates, setUpdates] = useState(initialUpdates);
  const [updTpl, setUpdTpl] = useState(updateTemplate ?? "");
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const usable = templates.filter((t) => t.usable);
  const chosen = templates.find((t) => t.id === tpl);
  const suggested = templates.find((t) => t.name === SUGGESTED.name);

  async function save(data: Record<string, unknown>, ok: string) {
    setMsg({});
    try {
      await api("/api/settings", "PATCH", data);
      setMsg({ ok });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ err: (e as Error).message });
      return false;
    }
  }

  async function toggleOffset(min: number) {
    const next = offsets.includes(min) ? offsets.filter((o) => o !== min) : [...offsets, min].sort((a, b) => b - a);
    if (await save({ apptReminderOffsets: next }, "Reminder times saved.")) setOffsets(next);
  }

  async function createSuggested(which: "reminder" | "update") {
    setMsg({});
    try {
      const t = await api<{ id: string }>("/api/templates", "POST", { ...(which === "reminder" ? SUGGESTED : SUGGESTED_UPDATE), submit: live });
      await api("/api/settings", "PATCH", which === "reminder" ? { apptTemplateId: t.id } : { apptUpdateTemplateId: t.id });
      if (which === "reminder") setTpl(t.id);
      else setUpdTpl(t.id);
      setMsg({
        ok: live
          ? "Template created and sent to WhatsApp for approval. Approval usually takes minutes to a few hours."
          : "Template draft created. Submit it from Templates once WhatsApp is connected.",
      });
      router.refresh();
    } catch (e) {
      setMsg({ err: (e as Error).message });
    }
  }

  return (
    <div className="card stack" id="appointments">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0 }}>Appointment reminders for customers</h2>
          <p className="muted small" style={{ margin: "4px 0 0" }}>
            Customers get a WhatsApp reminder before each appointment and can tap Confirm or Reschedule. Their answer updates the appointment and notifies the
            person it&apos;s with. Fewer no-shows, no phone calls.
          </p>
        </div>
        <Switch
          label="Appointment reminders"
          on={on}
          onChange={async (v) => {
            if (await save({ apptRemindersOn: v }, v ? "Reminders are on." : "Reminders are off.")) setOn(v);
          }}
        />
      </div>

      <div className="field">
        Send a reminder before the appointment (up to 3)
        <div className="offset-pills" role="group" aria-label="Reminder times">
          {CHOICES.map((c) => (
            <button
              key={c.min}
              type="button"
              className={offsets.includes(c.min) ? "on" : ""}
              aria-pressed={offsets.includes(c.min)}
              disabled={!on}
              onClick={() => toggleOffset(c.min)}
            >
              {offsets.includes(c.min) && "✓ "}
              {c.label} before
            </button>
          ))}
        </div>
      </div>

      <div className="grid2">
        <label className="field">
          Template (when the customer hasn&apos;t written in 24 hours)
          <select
            className="select"
            value={tpl}
            onChange={async (e) => {
              const id = e.target.value;
              if (await save({ apptTemplateId: id }, id ? "Template saved." : "Template removed.")) setTpl(id);
            }}
          >
            <option value="">None (only customers who wrote in the last 24 hours)</option>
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
            <span className="mono">{"{{1}}"}</span> first name · <span className="mono">{"{{2}}"}</span> appointment · <span className="mono">{"{{3}}"}</span> your
            business · <span className="mono">{"{{4}}"}</span> date and time · <span className="mono">{"{{5}}"}</span> location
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
          <div className="small muted" style={{ marginTop: 6 }}>
            Add quick-reply buttons named &ldquo;Confirm&rdquo; and &ldquo;Reschedule&rdquo; so customers can answer with one tap.
            {chosen.status !== "APPROVED" && " Reminders by template start once WhatsApp approves it."}
          </div>
        </div>
      )}
      {!suggested && (
        <div>
          <button type="button" className="btn btn-sm" onClick={() => createSuggested("reminder")}>
            {Icon.plus} Create the suggested template
          </button>
        </div>
      )}
      <p className="faint small" style={{ margin: 0 }}>
        Inside the 24-hour window the reminder is a free message with buttons. With a template, Meta charges a utility conversation. Customers who replied STOP
        never get reminders.
      </p>

      <div className="row" style={{ alignItems: "flex-start", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
        <div style={{ flex: 1 }}>
          <b>Tell customers about bookings</b>
          <p className="muted small" style={{ margin: "4px 0 0" }}>
            When you book or move an appointment, the option to tell the customer on WhatsApp starts ticked. You can untick it each time, and you choose
            each time you cancel one.
          </p>
        </div>
        <Switch
          label="Tell customers about bookings"
          on={updates}
          onChange={async (v) => {
            if (await save({ apptUpdatesOn: v }, v ? "Booking messages start ticked." : "Booking messages start unticked.")) setUpdates(v);
          }}
        />
      </div>
      <div className="grid2">
        <label className="field">
          Template for booking messages (when the customer hasn&apos;t written in 24 hours)
          <select
            className="select"
            value={updTpl}
            onChange={async (e) => {
              const id = e.target.value;
              if (await save({ apptUpdateTemplateId: id }, id ? "Template saved." : "Template removed.")) setUpdTpl(id);
            }}
          >
            <option value="">None (only customers who wrote in the last 24 hours)</option>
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
            <span className="mono">{"{{1}}"}</span> first name · <span className="mono">{"{{2}}"}</span> appointment · <span className="mono">{"{{3}}"}</span> your
            business · <span className="mono">{"{{4}}"}</span> what happened, e.g. &ldquo;booked for Mon, 21 Dec at 11:00 am&rdquo;
          </div>
        </div>
      </div>
      {!templates.some((t) => t.name === SUGGESTED_UPDATE.name) && (
        <div>
          <button type="button" className="btn btn-sm" onClick={() => createSuggested("update")}>
            {Icon.plus} Create the suggested booking template
          </button>
        </div>
      )}
      {msg.err && <div className="error">{msg.err}</div>}
      {msg.ok && <div className="success">{msg.ok}</div>}
    </div>
  );
}
