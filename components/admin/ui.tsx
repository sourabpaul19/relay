"use client";
// Small building blocks for the admin console: filters, modals, confirm-and-run actions, toasts.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/client";
import { Icon } from "../Icons";

/** Search box + selects that update the URL as you change them. */
export function Filters({
  search,
  selects = [],
}: {
  search?: string;
  selects?: { name: string; label: string; options: [string, string][] }[];
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);

  function go(key: string, value: string) {
    const p = new URLSearchParams(sp.toString());
    if (value) p.set(key, value);
    else p.delete(key);
    p.delete("page");
    router.replace(p.toString() ? `${path}?${p}` : path);
  }
  return (
    <div className="adm-filters">
      {search && (
        <div className="input-icon adm-search">
          {Icon.search}
          <input
            className="input"
            value={q}
            placeholder={search}
            onChange={(e) => {
              setQ(e.target.value);
              if (t.current) clearTimeout(t.current);
              const v = e.target.value.trim();
              t.current = setTimeout(() => go("q", v), 350);
            }}
          />
        </div>
      )}
      {selects.map((s) => (
        <select key={s.name} className="select" aria-label={s.label} value={sp.get(s.name) ?? ""} onChange={(e) => go(s.name, e.target.value)}>
          {s.options.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      ))}
    </div>
  );
}

let pushToast: ((m: { text: string; bad?: boolean }) => void) | null = null;
export const toast = (text: string, bad = false) => pushToast?.({ text, bad });

export function Toaster() {
  const [items, setItems] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  useEffect(() => {
    pushToast = (m) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { id, ...m }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
    };
    return () => {
      pushToast = null;
    };
  }, []);
  return (
    <div className="adm-toasts" role="status" aria-live="polite">
      {items.map((i) => (
        <div key={i.id} className={`adm-toast ${i.bad ? "bad" : ""}`}>
          {i.bad ? Icon.alert : Icon.check}
          <span>{i.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Calls an admin API, shows the outcome as a toast and refreshes the page data. */
export function useAdminAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown, okText?: string) {
    setBusy(true);
    try {
      const r = await api<{ message?: string }>(url, method, body);
      toast(r?.message || okText || "Saved.");
      router.refresh();
      return r;
    } catch (e) {
      toast((e as Error).message, true);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

export function Modal({ title, sub, onClose, children, wide }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className={`modal stack ${wide ? "adm-modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {sub && <p className="muted small" style={{ margin: "4px 0 0" }}>{sub}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** A "⋯" menu of row actions. It floats above the page so tables and cards never clip it. */
export function RowMenu({ items }: { items: { label: string; onClick: () => void; danger?: boolean; hidden?: boolean }[] }) {
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => {
      if (e.type === "mousedown" && (menu.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return;
      setPos(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setPos(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);
  function toggle() {
    if (pos) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    const right = window.innerWidth - r.right;
    setPos(r.bottom + 200 > window.innerHeight ? { position: "fixed", right, bottom: window.innerHeight - r.top + 4 } : { position: "fixed", right, top: r.bottom + 4 });
  }
  return (
    <div className="adm-rowmenu">
      <button ref={btn} className="btn btn-ghost btn-sm" aria-label="More actions" aria-expanded={!!pos} onClick={toggle}>{Icon.more}</button>
      {pos && (
        <div className="menu adm-menu" ref={menu} style={pos} role="menu">
          {items.filter((i) => !i.hidden).map((i) => (
            <button key={i.label} role="menuitem" className={i.danger ? "danger" : ""} onClick={() => { setPos(null); i.onClick(); }}>
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
