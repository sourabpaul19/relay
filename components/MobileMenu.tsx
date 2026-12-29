"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";

/**
 * On phones the sidebar becomes a drawer opened from a bar at the top (styles: "Mobile menu" in
 * globals.css). Used by the app's sidebar and the admin console's.
 */
export function useMobileMenu(path: string) {
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);

  useEffect(() => setOpen(false), [path]);

  useEffect(() => {
    if (!open) return;
    const opener = button.current;
    drawer.current?.querySelector<HTMLElement>(".drawer-close")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    // Turning the phone or widening the window brings the normal sidebar back.
    const wide = window.matchMedia("(min-width: 761px)");
    const onWide = () => wide.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      opener?.focus();
    };
  }, [open]);

  return { open, setOpen, close, drawer, button };
}

export function MobileBar({ menu, title, count = 0, className = "" }: { menu: ReturnType<typeof useMobileMenu>; title: string; count?: number; className?: string }) {
  return (
    <>
      <header className={`mobile-bar ${className}`}>
        <button
          ref={menu.button}
          className="icon-btn"
          onClick={() => menu.setOpen(true)}
          aria-label={count ? `Open menu, ${count} unread` : "Open menu"}
          aria-expanded={menu.open}
          aria-controls="main-menu"
        >
          {Icon.menu}
          {count > 0 && <span className="mobile-dot" />}
        </button>
        <span className="brand-mark">{title.slice(0, 1).toUpperCase()}</span>
        <b>{title}</b>
      </header>
      {menu.open && <div className="drawer-bg" onClick={menu.close} />}
    </>
  );
}

export function DrawerClose({ onClick }: { onClick: () => void }) {
  return (
    <button className="icon-btn drawer-close" onClick={onClick} aria-label="Close menu">
      {Icon.x}
    </button>
  );
}
