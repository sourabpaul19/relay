"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api, openSearch, subscribeEvents } from "@/lib/client";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
import { getNotifyPrefs, setNotifyPrefs } from "@/lib/notify";
import { initials } from "@/lib/util";
import NewWorkspace from "./NewWorkspace";
import { Icon } from "./Icons";
import NotificationBell from "./NotificationBell";
import { DrawerClose, MobileBar, useMobileMenu } from "./MobileMenu";

type Item = { href: string; label: string; icon: React.ReactNode; count?: number };

type Props = {
  brand: string;
  isOwner: boolean;
  user: { name: string; email: string };
  workspaces: { id: string; name: string; role: string }[];
  currentId: string;
  live: boolean;
  unread: number;
};

export default function Sidebar({ brand, user, workspaces, currentId, live, isOwner, unread: initialUnread }: Props) {
  const path = usePathname();
  const mobile = useMobileMenu(path);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState(false);
  const [email, setEmail] = useState<{ emailReminders: boolean; emailDigest: boolean; digestHour: number } | null>(null);
  useEffect(() => {
    if (menu && !email) api<{ emailReminders: boolean; emailDigest: boolean; digestHour: number }>("/api/me").then(setEmail, () => {});
  }, [menu, email]);
  const [unread, setUnread] = useState(initialUnread);
  const [theme, setTheme] = useState<ThemePref>("system");
  const [notify, setNotify] = useState({ desktop: false, sound: true });
  const [isMac, setIsMac] = useState(false);
  const footRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTheme(getThemePref());
    setNotify(getNotifyPrefs());
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  // Keep the inbox badge current: refresh on live events, with a slow fallback poll.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => api<{ unread: number }>("/api/inbox/summary").then((r) => setUnread(r.unread)).catch(() => {});
    const unsub = subscribeEvents((e) => {
      if (e.type !== "message" && e.type !== "conversation") return;
      if (t) clearTimeout(t);
      t = setTimeout(refresh, 400);
    });
    const iv = setInterval(refresh, 60000);
    return () => {
      unsub();
      clearInterval(iv);
      if (t) clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!footRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const groups: { label?: string; items: Item[] }[] = [
    {
      items: [
        { href: "/dashboard", label: "Dashboard", icon: Icon.dashboard },
        { href: "/inbox", label: "Inbox", icon: Icon.inbox, count: unread },
        { href: "/contacts", label: "Contacts", icon: Icon.contacts },
        { href: "/pipeline", label: "Pipeline", icon: Icon.pipeline },
        { href: "/tasks", label: "Follow-ups", icon: Icon.tasks },
        { href: "/appointments", label: "Appointments", icon: Icon.calendar },
      ],
    },
    {
      label: "Marketing",
      items: [
        { href: "/broadcasts", label: "Broadcasts", icon: Icon.broadcast },
        { href: "/templates", label: "Templates", icon: Icon.template },
        { href: "/automations", label: "Automations", icon: Icon.bolt },
      ],
    },
    { label: "Insights", items: [{ href: "/reports", label: "Reports", icon: Icon.reports }] },
    {
      label: "Manage",
      items: [
        { href: "/settings", label: "Settings", icon: Icon.settings },
        ...(isOwner ? [{ href: "/billing", label: "Billing", icon: Icon.billing }] : []),
      ],
    },
  ];

  async function switchTo(id: string) {
    if (id === "__new") return setAdding(true);
    await api("/api/workspaces/switch", "POST", { id });
    window.location.href = "/dashboard";
  }

  async function logout() {
    await api("/api/auth/logout", "POST");
    window.location.href = "/login";
  }

  function chooseTheme(t: ThemePref) {
    setTheme(t);
    setThemePref(t);
  }

  async function toggleDesktop() {
    let desktop = !notify.desktop;
    if (desktop && "Notification" in window && Notification.permission !== "granted") {
      desktop = (await Notification.requestPermission()) === "granted";
    }
    const next = { ...notify, desktop };
    setNotify(next);
    setNotifyPrefs(next);
  }

  async function toggleEmail(key: "emailReminders" | "emailDigest") {
    if (!email) return;
    const value = !email[key];
    setEmail({ ...email, [key]: value });
    try {
      await api("/api/me", "PATCH", { [key]: value });
    } catch {
      setEmail({ ...email });
    }
  }

  function toggleSound() {
    const next = { ...notify, sound: !notify.sound };
    setNotify(next);
    setNotifyPrefs(next);
  }

  return (
    <>
    <MobileBar menu={mobile} title={brand} count={unread} />
    <aside id="main-menu" ref={mobile.drawer} className={`sidebar ${mobile.open ? "open" : ""}`}>
      <div className="brand">
        <div className="brand-mark">{brand.slice(0, 1).toUpperCase()}</div> {brand}
        <DrawerClose onClick={mobile.close} />
      </div>
      <div className="ws-switch">
        <select value={currentId} onChange={(e) => switchTo(e.target.value)} aria-label="Workspace">
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
          <option value="__new">+ New workspace…</option>
        </select>
      </div>
      <div className="side-tools">
        <button className="side-search" onClick={() => { mobile.close(); openSearch(); }}>
          {Icon.search} Search…
          <kbd>{isMac ? "⌘" : "Ctrl"} K</kbd>
        </button>
        <NotificationBell />
      </div>
      <nav className="nav" onClick={mobile.close}>
        {groups.map((g, i) => (
          <div key={i} className="nav">
            {g.label && <div className="nav-label">{g.label}</div>}
            {g.items.map((n) => (
              <Link key={n.href} href={n.href} className={path.startsWith(n.href) ? "active" : ""}>
                {n.icon}
                {n.label}
                {!!n.count && <span className="count" aria-label={`${n.count} unread`}>{n.count > 99 ? "99+" : n.count}</span>}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="side-foot" ref={footRef}>
        <div className="conn">
          <span className="dot" style={{ background: live ? "var(--brand)" : "var(--warn)" }} />
          {live ? "WhatsApp connected" : <Link href="/settings">Sandbox mode: connect WhatsApp</Link>}
        </div>
        <button className="user-btn" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu">
          <span className="avatar sm">{initials(user.name)}</span>
          <span style={{ minWidth: 0 }}>
            <div className="who">{user.name}</div>
            <div className="email">{user.email}</div>
          </span>
          <span className="faint" style={{ marginLeft: "auto" }}>⋯</span>
        </button>
        {menu && (
          <div className="menu up" role="menu">
            <div className="menu-label">Theme</div>
            <div className="seg-inline">
              {(["light", "dark", "system"] as const).map((t) => (
                <button key={t} className={theme === t ? "on" : ""} onClick={() => chooseTheme(t)} role="menuitemradio" aria-checked={theme === t}>
                  {t === "light" ? "☀ Light" : t === "dark" ? "☾ Dark" : "Auto"}
                </button>
              ))}
            </div>
            <hr />
            <div className="menu-label">Email me about follow-ups</div>
            <button onClick={() => toggleEmail("emailReminders")} role="menuitemcheckbox" aria-checked={!!email?.emailReminders} disabled={!email}>
              <input type="checkbox" readOnly checked={!!email?.emailReminders} tabIndex={-1} /> When one is due
            </button>
            <button onClick={() => toggleEmail("emailDigest")} role="menuitemcheckbox" aria-checked={!!email?.emailDigest} disabled={!email}>
              <input type="checkbox" readOnly checked={!!email?.emailDigest} tabIndex={-1} /> Morning summary ({email?.digestHour ?? 8} AM)
            </button>
            <div className="menu-label">New message alerts</div>
            <button onClick={toggleDesktop} role="menuitemcheckbox" aria-checked={notify.desktop}>
              <input type="checkbox" readOnly checked={notify.desktop} tabIndex={-1} /> Desktop notifications
            </button>
            <button onClick={toggleSound} role="menuitemcheckbox" aria-checked={notify.sound}>
              <input type="checkbox" readOnly checked={notify.sound} tabIndex={-1} /> Sound
            </button>
            <hr />
            <button onClick={() => { setMenu(false); mobile.close(); openSearch(">"); }}>{Icon.command} Commands &amp; shortcuts</button>
            <Link href="/settings" onClick={() => setMenu(false)}>{Icon.settings} Settings</Link>
            <button onClick={logout}>{Icon.logout} Sign out</button>
          </div>
        )}
      </div>
      {adding && (
        <div className="modal-bg" onClick={() => setAdding(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>New workspace</h2>
            <p className="muted">Agencies: create one workspace per client, each with its own WhatsApp number.</p>
            <NewWorkspace />
          </div>
        </div>
      )}
    </aside>
    </>
  );
}
