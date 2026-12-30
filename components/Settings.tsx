"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { MyNotificationsCard, StaffTemplateCard, type TemplateOption } from "./NotificationSettings";
import { AppointmentRemindersCard } from "./AppointmentSettings";
import PasswordCard from "./PasswordCard";
import WhatsAppSignup from "./WhatsAppSignup";
import CopyField from "./CopyField";

type Ws = {
  name: string;
  timezone: string;
  hoursStart: number;
  hoursEnd: number;
  workingDays: string;
  waPhoneNumberId: string;
  waBusinessAccountId: string;
  waDisplayNumber: string;
  hasToken: boolean;
  live: boolean;
  connectedVia: string;
};
type Webhook = {
  url: string;
  verifyToken: string;
  hasSecret: boolean;
  verifiedAt: string | null;
  lastAt: string | null;
  /** The platform has its own Meta app that can deliver messages too. */
  platformApp: boolean;
};
type Stage = { id: string; name: string; color: string };
type Member = { id: string; userId: string; role: string; name: string; email: string };
type PendingInvite = { id: string; email: string; role: string; expiresAt: string };
type AccountInfo = { name: string; brandName: string; brandColor: string; whiteLabel: boolean };
type Log = { id: string; at: string; user: string | null; action: string; detail: string };

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function useAction() {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  async function run(fn: () => Promise<unknown>, success = "Saved.") {
    setErr("");
    setOk("");
    try {
      await fn();
      setOk(success);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  const banner = (
    <>
      {err && <div className="error">{err}</div>}
      {ok && <div className="success">{ok}</div>}
    </>
  );
  return { run, banner };
}

export default function Settings(props: {
  canEdit: boolean;
  meId: string;
  email: string;
  ws: Ws;
  webhook: Webhook;
  signup: Signup;
  stages: Stage[];
  members: Member[];
  invites: PendingInvite[];
  account: AccountInfo | null;
  logs: Log[];
  templates: TemplateOption[];
  staffTemplateId: string | null;
  appt: { on: boolean; offsets: number[]; templateId: string | null; updates: boolean; updateTemplateId: string | null };
}) {
  const { canEdit, ws } = props;
  const mine = <MyNotificationsCard live={ws.live} waNumber={ws.waDisplayNumber} />;
  const password = <PasswordCard email={props.email} />;
  if (!canEdit) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Settings</h1>
            <p className="muted">{ws.name}</p>
          </div>
        </div>
        <div className="settings-grid">
          {mine}
          <div className="settings-col">
            {password}
            <div className="card">Only workspace owners and admins can change the workspace settings.</div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">{ws.name}</p>
        </div>
      </div>
      <div className="settings-grid">
        <WhatsAppCard ws={ws} webhook={props.webhook} signup={props.signup} />
        <div className="settings-col">
          <WorkspaceCard ws={ws} />
          <StagesCard stages={props.stages} />
        </div>
        {mine}
        <StaffTemplateCard templates={props.templates} current={props.staffTemplateId} live={ws.live} />
        <AppointmentRemindersCard on={props.appt.on} updates={props.appt.updates} updateTemplate={props.appt.updateTemplateId} offsets={props.appt.offsets} templates={props.templates} current={props.appt.templateId} live={ws.live} />
        <TeamCard members={props.members} invites={props.invites} meId={props.meId} />
        {props.account ? (
          <div className="settings-col">
            <AccountCard account={props.account} />
            {password}
          </div>
        ) : (
          password
        )}
        <div className="span-all">
          <ActivityCard logs={props.logs} />
        </div>
      </div>
    </div>
  );
}

type Signup = { appId: string; configId: string; graphVersion: string } | null;

/** How to point the customer's own Meta app at this workspace. */
function IncomingSetup({ ws, webhook }: { ws: Ws; webhook: Webhook }) {
  const at = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: ws.timezone, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const reachable = webhook.url.startsWith("https://");
  const bySignup = ws.connectedVia === "signup";
  // A number added by hand without its own secret is served by the platform's Meta app, if there is one.
  const byPlatform = !bySignup && ws.live && !webhook.hasSecret && webhook.platformApp;
  return (
    <div className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
      <h3 style={{ margin: 0 }}>Receive messages</h3>
      {bySignup ? (
        <p className="muted small" style={{ margin: 0 }}>Set up automatically when you connected with Facebook. There&apos;s nothing to do here.</p>
      ) : (
        <>
          {byPlatform && (
            <div className="notice">
              No app secret is saved, so messages only arrive if your provider added this number to their Meta app. If you use your own Meta app, follow these steps.
            </div>
          )}
          {!reachable && <div className="notice">This site isn&apos;t on a public https:// address yet, so Meta can&apos;t reach it.</div>}
          <ol className="small stack" style={{ margin: 0, paddingLeft: 18, gap: 6 }}>
            <li>Save the app secret above{webhook.hasSecret ? <> <span className="badge green">done</span></> : "."}</li>
            <li>In your Meta app, open WhatsApp → Configuration → Webhook → Edit, and paste these two values:</li>
          </ol>
          <CopyField label="Callback URL" value={webhook.url} />
          <CopyField label="Verify token" value={webhook.verifyToken} />
          <ol start={3} className="small stack" style={{ margin: 0, paddingLeft: 18, gap: 6 }}>
            <li>Click <b>Verify and save</b>, then turn on the <b>messages</b> field.</li>
            <li>Switch your Meta app to <b>Live</b>, then send a WhatsApp message to your number to check.</li>
          </ol>
          <div className="small">
            <div>
              Address checked by Meta:{" "}
              {webhook.verifiedAt ? <span className="badge green">{at(webhook.verifiedAt)}</span> : <span className="badge amber">not yet</span>}
            </div>
            <div style={{ marginTop: 6 }}>
              Last update from WhatsApp: {webhook.lastAt ? <span className="badge green">{at(webhook.lastAt)}</span> : <span className="badge">none yet</span>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function WhatsAppCard({ ws, webhook, signup }: { ws: Ws; webhook: Webhook; signup: Signup }) {
  const { run, banner } = useAction();
  const [info, setInfo] = useState("");
  const [problems, setProblems] = useState<string[]>([]);

  const actions = ws.live && (
    <div className="row" style={{ flexWrap: "wrap" }}>
      <button
        type="button"
        className="btn"
        onClick={() =>
          run(async () => {
            setInfo("");
            setProblems([]);
            const r = await api<{ display_phone_number?: string; verified_name?: string; quality_rating?: string; problems: string[] }>("/api/settings/test", "POST");
            setProblems(r.problems);
            setInfo(`Connected to ${r.verified_name ?? "?"} (${r.display_phone_number ?? "?"}), quality ${r.quality_rating ?? "n/a"}.`);
          }, "Meta accepted the connection.")
        }
      >
        Test connection
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-danger"
        onClick={() => confirm("Disconnect WhatsApp? The workspace goes back to sandbox mode.") && run(() => api("/api/settings", "PATCH", { disconnect: true }), "Disconnected.")}
      >
        Disconnect
      </button>
    </div>
  );

  const manual = (
    <>
      <form method="post"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          const form = e.currentTarget;
          setInfo("");
          setProblems([]);
          run(async () => {
            const r = await api<{ warning?: string }>("/api/settings", "PATCH", f);
            if (r.warning) setProblems([r.warning]);
            for (const n of ["waAccessToken", "waAppSecret"]) (form.elements.namedItem(n) as HTMLInputElement).value = "";
          }, "WhatsApp settings saved.");
        }}
      >
        <p className="muted small" style={{ margin: 0 }}>
          From Meta for Developers: the Phone number ID and WhatsApp Business Account ID, and a permanent System User access token with{" "}
          <span className="mono">whatsapp_business_messaging</span> and <span className="mono">whatsapp_business_management</span> permissions.
        </p>
        <div className="grid3">
          <label className="field">
            Phone number ID
            <input className="input mono" name="waPhoneNumberId" defaultValue={ws.waPhoneNumberId} placeholder="1234567890" />
          </label>
          <label className="field">
            WhatsApp Business Account ID
            <input className="input mono" name="waBusinessAccountId" defaultValue={ws.waBusinessAccountId} />
          </label>
          <label className="field">
            Display number (optional)
            <input className="input" name="waDisplayNumber" defaultValue={ws.waDisplayNumber} placeholder="+91 98123 45678" />
          </label>
        </div>
        <label className="field">
          Access token {ws.hasToken && <span className="badge green" style={{ marginLeft: 6 }}>saved, encrypted</span>}
          <input
            className="input mono"
            name="waAccessToken"
            type="password"
            autoComplete="off"
            placeholder={ws.hasToken ? "Leave blank to keep the saved token" : "EAAG…"}
          />
        </label>
        <label className="field">
          <span>
            App secret{" "}
            {webhook.hasSecret && <span className="badge green" style={{ marginLeft: 6 }}>saved, encrypted</span>}
          </span>
          <input
            className="input mono"
            name="waAppSecret"
            type="password"
            autoComplete="off"
            placeholder={webhook.hasSecret ? "Leave blank to keep the saved secret" : "32 letters and numbers"}
          />
          <span className="faint small">In your Meta app: App settings → Basic → App secret. It proves that incoming messages really come from Meta.</span>
        </label>
        <div className="row">
          <span className="spacer" />
          <button className="btn">Save connection</button>
        </div>
      </form>

      <IncomingSetup ws={ws} webhook={webhook} />
    </>
  );

  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>WhatsApp Business connection</h2>
        <span className={`badge ${ws.live ? "green" : "amber"}`}>{ws.live ? "Connected" : "Sandbox mode"}</span>
      </div>
      {ws.live && (
        <div className="wa-connected">
          <div>
            <div className="strong">{ws.waDisplayNumber || `Phone number ID ${ws.waPhoneNumberId}`}</div>
            <div className="muted small">
              {ws.connectedVia === "signup" ? "Connected with Facebook" : "Connected with details entered by hand"} · WhatsApp account {ws.waBusinessAccountId || "not set"}
            </div>
          </div>
          {actions}
        </div>
      )}
      {banner}
      {info && <div className="success">{info}</div>}
      {problems.map((p) => (
        <div key={p} className="notice">{p}</div>
      ))}
      {signup ? (
        <>
          {!ws.live && (
            <p className="muted small" style={{ margin: 0 }}>
              Connect your business number to send and receive real WhatsApp messages. Sign in with the Facebook account that manages your business,
              then follow Meta&apos;s steps: choose or create your business, add your number and enter the code Meta sends to it. The number can&apos;t
              be on the WhatsApp or WhatsApp Business phone app at the same time.
            </p>
          )}
          <WhatsAppSignup {...signup} reconnect={ws.live} />
          <details className="wa-manual">
            <summary>Enter the details by hand instead</summary>
            <div className="stack" style={{ marginTop: 12 }}>{manual}</div>
          </details>
        </>
      ) : (
        <>
          <p className="muted small" style={{ margin: 0 }}>Uses the official WhatsApp Cloud API.</p>
          {manual}
        </>
      )}
    </div>
  );
}

function WorkspaceCard({ ws }: { ws: Ws }) {
  const { run, banner } = useAction();
  const [days, setDays] = useState(ws.workingDays.split(",").filter(Boolean));

  return (
    <form method="post"
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        run(() => api("/api/settings", "PATCH", { ...f, workingDays: days.sort().join(",") }));
      }}
    >
      <h2>Workspace & business hours</h2>
      <div className="grid2">
        <label className="field">
          Workspace name
          <input className="input" name="name" defaultValue={ws.name} required />
        </label>
        <label className="field">
          Timezone (IANA)
          <input className="input" name="timezone" defaultValue={ws.timezone} placeholder="Asia/Kolkata" list="tz-list" />
          <datalist id="tz-list">
            {["UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "America/Sao_Paulo", "Africa/Lagos", "Australia/Sydney"].map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className="field">
          Opens at (hour, 0 to 24)
          <input className="input" name="hoursStart" type="number" min={0} max={24} defaultValue={ws.hoursStart} />
        </label>
        <label className="field">
          Closes at (hour, 0 to 24)
          <input className="input" name="hoursEnd" type="number" min={0} max={24} defaultValue={ws.hoursEnd} />
        </label>
      </div>
      <div className="row wrap">
        <span className="small muted">Working days:</span>
        {DAYS.map((d, i) => (
          <label key={d} className="check">
            <input
              type="checkbox"
              checked={days.includes(String(i))}
              onChange={(e) => setDays((ds) => (e.target.checked ? [...ds, String(i)] : ds.filter((x) => x !== String(i))))}
            />
            {d}
          </label>
        ))}
      </div>
      {banner}
      <div className="row">
        <span className="small muted">The away-message automation fires outside these hours.</span>
        <span className="spacer" />
        <button className="btn btn-primary">Save</button>
      </div>
    </form>
  );
}

function StagesCard({ stages }: { stages: Stage[] }) {
  const { run, banner } = useAction();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#0f7a5c");

  return (
    <div className="card stack">
      <h2>Pipeline stages</h2>
      {stages.map((s, i) => (
        <div key={s.id} className="row">
          <input
            type="color"
            defaultValue={s.color}
            onBlur={(e) => e.target.value !== s.color && run(() => api(`/api/stages/${s.id}`, "PATCH", { color: e.target.value }))}
            style={{ width: 34, height: 30, border: 0, background: "none" }}
            aria-label="Colour"
          />
          <input
            className="input"
            defaultValue={s.name}
            onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && run(() => api(`/api/stages/${s.id}`, "PATCH", { name: e.target.value }))}
          />
          <button className="btn btn-sm" disabled={i === 0} onClick={() => run(() => api(`/api/stages/${s.id}`, "PATCH", { move: "up" }))} aria-label="Move up">↑</button>
          <button className="btn btn-sm" disabled={i === stages.length - 1} onClick={() => run(() => api(`/api/stages/${s.id}`, "PATCH", { move: "down" }))} aria-label="Move down">↓</button>
          <button
            className="btn btn-sm btn-ghost btn-danger"
            onClick={() => confirm(`Delete stage "${s.name}"? Leads in it keep their data but leave the pipeline.`) && run(() => api(`/api/stages/${s.id}`, "DELETE"), "Stage deleted.")}
          >
            Delete
          </button>
        </div>
      ))}
      <form method="post"
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/api/stages", "POST", { name, color }), "Stage added.");
          setName("");
        }}
      >
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 34, height: 30, border: 0, background: "none" }} />
        <input className="input" placeholder="New stage name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()}>Add stage</button>
      </form>
      {banner}
    </div>
  );
}

function TeamCard({ members, invites, meId }: { members: Member[]; invites: PendingInvite[]; meId: string }) {
  const { run, banner } = useAction();
  const [link, setLink] = useState("");

  return (
    <div className="card stack">
      <h2>Team</h2>
      <div className="table-wrap" style={{ boxShadow: "none" }}>
        <table className="table">
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>
                  <b>{m.name}</b> {m.userId === meId && <span className="faint small">(you)</span>}
                  <div className="faint small">{m.email}</div>
                </td>
                <td style={{ width: 170 }}>
                  {m.role === "owner" || m.userId === meId ? (
                    <span className="badge">{m.role}</span>
                  ) : (
                    <select
                      className="select"
                      style={{ height: 30 }}
                      value={m.role}
                      aria-label={`Role for ${m.name}`}
                      onChange={(e) => run(() => api(`/api/team/${m.id}`, "PATCH", { role: e.target.value }), "Role updated.")}
                    >
                      <option value="agent">Agent</option>
                      <option value="admin">Admin</option>
                    </select>
                  )}
                </td>
                <td style={{ textAlign: "right", width: 90 }}>
                  {m.role !== "owner" && m.userId !== meId && (
                    <button
                      className="btn btn-sm btn-ghost btn-danger"
                      onClick={() => confirm(`Remove ${m.name} from this workspace?`) && run(() => api(`/api/team/${m.id}`, "DELETE"), "Removed.")}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {invites.map((i) => (
              <tr key={i.id}>
                <td>
                  <span className="muted">{i.email}</span>
                  <div className="faint small">Invited · expires {new Date(i.expiresAt).toLocaleDateString()}</div>
                </td>
                <td>
                  <span className="badge amber">pending {i.role}</span>
                </td>
                <td style={{ textAlign: "right" }}>
                  <button className="btn btn-sm btn-ghost btn-danger" onClick={() => run(() => api(`/api/invites/${i.id}`, "DELETE"), "Invite revoked.")}>
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form method="post"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setLink("");
          run(async () => {
            const r = await api<{ link?: string }>("/api/team", "POST", Object.fromEntries(new FormData(form)));
            form.reset();
            if (r.link) setLink(r.link);
          }, "Invite sent. It works for 7 days.");
        }}
      >
        <h3>Invite a teammate</h3>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label className="field" style={{ flex: 1 }}>
            Email
            <input className="input" name="email" type="email" required />
          </label>
          <label className="field" style={{ width: 300 }}>
            Role
            <select className="select" name="role">
              <option value="agent">Agent: inbox, contacts, pipeline</option>
              <option value="admin">Admin: also settings and broadcasts</option>
            </select>
          </label>
          <button className="btn btn-primary">Send invite</button>
        </div>
        {banner}
        {link && (
          <div className="notice">
            Email isn&apos;t configured on this server, so share this invite link yourself:
            <input className="input mono" readOnly value={link} onFocus={(e) => e.target.select()} style={{ marginTop: 6 }} />
          </div>
        )}
      </form>
    </div>
  );
}

function AccountCard({ account }: { account: AccountInfo }) {
  const { run, banner } = useAction();
  return (
    <form method="post"
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        run(() => api("/api/account", "PATCH", f));
      }}
    >
      <h2>Account & branding</h2>
      <div className="grid2">
        <label className="field">
          Account name (shown on invoices)
          <input className="input" name="name" defaultValue={account.name} required />
        </label>
      </div>
      {account.whiteLabel ? (
        <div className="grid2">
          <label className="field">
            Brand name shown to your team and clients
            <input className="input" name="brandName" defaultValue={account.brandName} placeholder="e.g. Acme Digital" maxLength={40} />
          </label>
          <label className="field">
            Brand colour
            <input className="input" name="brandColor" type="color" defaultValue={account.brandColor || "#0f7a5c"} style={{ padding: 2 }} />
          </label>
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          White-label branding (your own name and colour across the app) isn't part of your plan. <a href="/billing">See plans</a>
        </p>
      )}
      {banner}
      <div className="row">
        <span className="spacer" />
        <button className="btn btn-primary">Save</button>
      </div>
    </form>
  );
}

function ActivityCard({ logs }: { logs: Log[] }) {
  return (
    <div className="card">
      <h2>Activity log</h2>
      <p className="muted small">Recent security and admin actions in this workspace.</p>
      <div className="table-wrap" style={{ boxShadow: "none", maxHeight: 360 }}>
        <table className="table">
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="small faint" style={{ whiteSpace: "nowrap", width: 150 }} suppressHydrationWarning>
                  {new Date(l.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </td>
                <td style={{ width: 140 }}>{l.user ?? "System"}</td>
                <td>
                  <span className="mono">{l.action}</span>
                  {l.detail && <span className="muted small"> · {l.detail}</span>}
                </td>
              </tr>
            ))}
            {!logs.length && (
              <tr>
                <td className="muted">Nothing yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
