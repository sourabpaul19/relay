"use client";
// Bell in the sidebar: follow-ups that came due and conversations assigned to you.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, subscribeEvents } from "@/lib/client";
import { fmtAgo } from "@/lib/util";
import { Icon } from "./Icons";

type Item = { id: string; type: string; title: string; body: string; link: string; readAt: string | null; createdAt: string };

export const NOTIF_KIND: Record<string, { icon: React.ReactNode; label: string; tone: string }> = {
  task_due: { icon: Icon.clock, label: "Follow-up", tone: "amber" },
  assigned: { icon: Icon.user, label: "Assigned", tone: "blue" },
  appointment: { icon: Icon.calendar, label: "Appointment", tone: "violet" },
  message: { icon: Icon.message, label: "Message", tone: "green" },
};
const kindOf = (t: string) => NOTIF_KIND[t] ?? { icon: Icon.bell, label: "Update", tone: "green" };

export const ago = (iso: string) => {
  const a = fmtAgo(iso);
  return a === "now" ? "Just now" : `${a} ago`;
};

function dayGroup(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return "Earlier";
}

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [ring, setRing] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  const load = () =>
    api<{ items: Item[]; unread: number }>("/api/notifications")
      .then((r) => {
        setItems(r.items);
        setUnread(r.unread);
      })
      .catch(() => {});

  useEffect(() => {
    load();
    return subscribeEvents((e) => {
      if (e.type !== "notification") return;
      load();
      setRing(true);
      setTimeout(() => setRing(false), 900);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  function toggle() {
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ top: Math.max(12, Math.min(r.top, window.innerHeight - 560)), left: r.right + 10 });
    if (!open) load();
    setOpen(!open);
  }

  function setRead(n: Item, read: boolean) {
    setItems((l) => l.map((x) => (x.id === n.id ? { ...x, readAt: read ? new Date().toISOString() : null } : x)));
    setUnread((u) => Math.max(0, u + (read ? -1 : 1)));
    api("/api/notifications", "POST", { ids: [n.id], ...(read ? {} : { unread: true }) }).catch(() => {});
  }

  function openItem(n: Item) {
    setOpen(false);
    if (!n.readAt) setRead(n, true);
    if (n.link) router.push(n.link);
  }

  async function readAll() {
    setItems((l) => l.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
    setUnread(0);
    await api("/api/notifications", "POST", { all: true }).catch(() => {});
  }

  const go = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    router.push(href);
  };

  const shown = tab === "unread" ? items.filter((n) => !n.readAt) : items;
  const groups = useMemo(() => {
    const out: [string, Item[]][] = [];
    for (const n of shown) {
      const g = dayGroup(n.createdAt);
      const last = out.at(-1);
      if (last && last[0] === g) last[1].push(n);
      else out.push([g, [n]]);
    }
    return out;
  }, [shown]);

  return (
    <>
      <button
        ref={btn}
        className={`icon-btn bell ${open ? "on" : ""} ${ring ? "ring" : ""}`}
        onClick={toggle}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
      >
        {Icon.bell}
        {unread > 0 && <span className="bell-n">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div ref={pop} className="np" style={{ top: pos.top, left: pos.left }} role="dialog" aria-label="Notifications">
          <div className="np-head">
            <div className="np-title">
              Notifications
              {unread > 0 && <span className="np-count">{unread} new</span>}
            </div>
            <span className="spacer" />
            <button className="icon-btn" onClick={readAll} disabled={!unread} title="Mark all as read" aria-label="Mark all as read">
              {Icon.checkAll}
            </button>
            <a className="icon-btn" href="/settings" onClick={go("/settings")} title="Reminder settings" aria-label="Reminder settings">
              {Icon.settings}
            </a>
          </div>
          <div className="np-tabs" role="tablist">
            {(["all", "unread"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t === "all" ? "All" : "Unread"}
                {t === "unread" && unread > 0 && <span className="np-tab-n">{unread}</span>}
              </button>
            ))}
          </div>
          <div className="np-list">
            {shown.length === 0 && (
              <div className="np-empty">
                <span className="np-empty-ic">{Icon.bell}</span>
                <b>{tab === "unread" ? "You're all caught up" : "No notifications yet"}</b>
                <span>Follow-up reminders, appointment replies and chats assigned to you will show up here.</span>
              </div>
            )}
            {groups.map(([g, list]) => (
              <div key={g} role="group" aria-label={g}>
                <div className="np-group">{g}</div>
                {list.map((n) => {
                  const k = kindOf(n.type);
                  return (
                    <div key={n.id} className={`np-item ${n.readAt ? "" : "is-unread"}`}>
                      <button className="np-main" onClick={() => openItem(n)}>
                        <span className={`np-ic ${k.tone}`}>{k.icon}</span>
                        <span className="np-text">
                          <span className="np-t">{n.title}</span>
                          {n.body && <span className="np-s">{n.body}</span>}
                          <span className="np-meta" suppressHydrationWarning>
                            <span className={`np-chip ${k.tone}`}>{k.label}</span>
                            {ago(n.createdAt)}
                          </span>
                        </span>
                      </button>
                      <button
                        className="np-dot-btn"
                        onClick={() => setRead(n, !n.readAt)}
                        title={n.readAt ? "Mark as unread" : "Mark as read"}
                        aria-label={n.readAt ? "Mark as unread" : "Mark as read"}
                      >
                        <span className="np-dot" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="np-foot">
            <a href="/tasks" onClick={go("/tasks")}>
              {Icon.tasks} View all follow-ups
            </a>
          </div>
        </div>
      )}
    </>
  );
}
