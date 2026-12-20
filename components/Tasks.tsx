"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { fmtDateTime } from "@/lib/util";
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


export default function Tasks({ tasks: all, me }: { tasks: T[]; me: string }) {
  const router = useRouter();
  const [who, setWho] = useState<"all" | "mine">("all");
  const [view, setView] = useState<string>("");
  const [q, setQ] = useState("");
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

  async function toggle(t: T) {
    await api(`/api/tasks/${t.id}`, "PATCH", { done: !t.done });
    router.refresh();
  }
  async function remove(t: T) {
    await api(`/api/tasks/${t.id}`, "DELETE");
    router.refresh();
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Follow-ups</h1>
          <p className="muted">Reminders you set from a conversation. Add new ones in the inbox side panel.</p>
        </div>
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
      {tasks.length === 0 && <div className="card empty">{all.length ? "No follow-ups match." : "No follow-ups yet."}</div>}
      {groups.map(([label, items]) =>
        items.length && (!view || view === label) ? (
          <div key={label} className="card">
            <h2 className={label === "Overdue" ? "overdue" : ""}>
              {label} <span className="badge">{items.length}</span>
            </h2>
            <div className="stack" style={{ gap: 8 }}>
              {items.map((t) => (
                <div key={t.id} className={`task ${t.done ? "done" : ""}`} style={{ alignItems: "center" }}>
                  <input type="checkbox" checked={t.done} onChange={() => toggle(t)} />
                  <span style={{ flex: 1 }}>
                    {t.title} · <Link href={`/inbox?c=${t.contactId}`}>{t.contactName}</Link>
                  </span>
                  <span className={`small ${label === "Overdue" ? "overdue" : "faint"}`} suppressHydrationWarning>
                    {fmtDateTime(t.dueAt)}
                  </span>
                  {t.assignee && <span className="badge">{t.assignee}</span>}
                  <button className="btn btn-sm btn-ghost" onClick={() => remove(t)} aria-label="Delete">×</button>
                </div>
              ))}
            </div>
          </div>
        ) : null
      )}
    </div>
  );
}
