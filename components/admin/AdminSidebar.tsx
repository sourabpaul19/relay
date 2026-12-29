"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { initials } from "@/lib/util";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
import { Icon } from "../Icons";
import { DrawerClose, MobileBar, useMobileMenu } from "../MobileMenu";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "Relay";

type Item = { href: string; label: string; icon: React.ReactNode; count?: number; exact?: boolean };

export default function AdminSidebar({ name, email, attention }: { name: string; email: string; attention: number }) {
  const path = usePathname();
  const mobile = useMobileMenu(path);
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState<ThemePref>("system");
  const [q, setQ] = useState("");
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => setTheme(getThemePref()), []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !foot.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const groups: { label?: string; items: Item[] }[] = [
    { items: [{ href: "/admin", label: "Overview", icon: Icon.dashboard, exact: true, count: attention }] },
    {
      label: "Customers",
      items: [
        { href: "/admin/accounts", label: "Accounts", icon: Icon.building },
        { href: "/admin/users", label: "Users", icon: Icon.contacts },
        { href: "/admin/payments", label: "Payments", icon: Icon.card },
      ],
    },
    {
      label: "Insights",
      items: [
        { href: "/admin/reports", label: "Reports", icon: Icon.reports },
        { href: "/admin/activity", label: "Activity log", icon: Icon.activity },
      ],
    },
    {
      label: "Platform",
      items: [
        { href: "/admin/plans", label: "Plans", icon: Icon.billing },
        { href: "/admin/razorpay", label: "Billing settings", icon: Icon.settings },
        { href: "/admin/system", label: "System health", icon: Icon.server },
        { href: "/admin/team", label: "Admin team", icon: Icon.shield },
      ],
    },
  ];
  const isOn = (i: Item) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));

  async function signOut() {
    await api("/api/auth/admin/logout", "POST");
    window.location.href = "/admin/login";
  }

  return (
    <>
    <MobileBar menu={mobile} title={`${APP_NAME} admin`} className="adm-side" />
    <aside id="main-menu" ref={mobile.drawer} className={`sidebar adm-side ${mobile.open ? "open" : ""}`}>
      <div className="brand">
        <div className="brand-mark">{APP_NAME.slice(0, 1)}</div>
        <div className="adm-brand-text">
          {APP_NAME}
          <span>Admin console</span>
        </div>
        <DrawerClose onClick={mobile.close} />
      </div>
      <form
        className="input-icon adm-side-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim()) return;
          mobile.close();
          router.push(`/admin/accounts?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        {Icon.search}
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an account or email" aria-label="Find an account or email" />
      </form>
      <nav className="nav" onClick={mobile.close}>
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.label && <div className="nav-label">{g.label}</div>}
            {g.items.map((i) => (
              <Link key={i.href} href={i.href} className={isOn(i) ? "active" : ""}>
                {i.icon}
                {i.label}
                {!!i.count && <span className="count adm-count" title="Accounts that need attention">{i.count}</span>}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="side-foot" ref={foot}>
        <div className="adm-env">{Icon.shield} Platform admin · restricted area</div>
        <button className="user-btn" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          <span className="avatar sm adm-avatar">{initials(name)}</span>
          <span style={{ minWidth: 0 }}>
            <div className="who">{name}</div>
            <div className="email">{email}</div>
          </span>
          <span className="faint" style={{ marginLeft: "auto" }}>⋯</span>
        </button>
        {menu && (
          <div className="menu up">
            <Link href="/admin/team#me" onClick={() => setMenu(false)}>{Icon.lock} Password and sessions</Link>
            <div className="menu-label">Theme</div>
            <div className="seg-inline">
              {(["light", "dark", "system"] as ThemePref[]).map((t) => (
                <button key={t} className={theme === t ? "on" : ""} onClick={() => { setThemePref(t); setTheme(t); }}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
            <hr />
            <button onClick={signOut}>{Icon.logout} Sign out</button>
          </div>
        )}
      </div>
    </aside>
    </>
  );
}
