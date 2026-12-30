"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { setThemePref } from "@/lib/theme";
import { fmtPhone, fmtTime, initials } from "@/lib/util";
import { Icon } from "./Icons";

type Results = {
  contacts: { id: string; name: string; phone: string; company: string; email: string }[];
  messages: { id: string; body: string; direction: string; kind: string; createdAt: string; contact: { id: string; name: string; phone: string } }[];
  templates: { id: string; name: string; body: string; status: string }[];
  broadcasts: { id: string; name: string; status: string; total: number }[];
  tasks: { id: string; title: string; dueAt: string; done: boolean; contact: { id: string; name: string; phone: string } }[];
};

type Item = { group: string; key: string; icon: React.ReactNode; title: string; sub?: string; run: () => void };

/** Marks every case-insensitive occurrence of `q` in `text`. */
function Hl({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

/** A window of text around the first match, so long messages show the relevant part. */
function snippet(body: string, q: string) {
  const i = body.toLowerCase().indexOf(q.toLowerCase());
  if (i < 30) return body.slice(0, 110);
  return "…" + body.slice(i - 30, i + 80);
}

export default function CommandPalette({ isOwner }: { isOwner: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setQ("");
      }
    };
    const onOpen = (e: Event) => {
      setOpen(true);
      setQ((e as CustomEvent<string>).detail || "");
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("relay:search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("relay:search", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0);
    else setRes(null);
  }, [open]);

  const commandMode = q.startsWith(">");
  const term = commandMode ? q.slice(1).trim() : q.trim();

  // Debounced server search.
  useEffect(() => {
    if (!open || commandMode || term.length < 2) {
      setRes(null);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      api<Results>(`/api/search?q=${encodeURIComponent(term)}`)
        .then(setRes)
        .catch(() => setRes(null))
        .finally(() => setLoading(false));
    }, 160);
    return () => clearTimeout(t);
  }, [term, open, commandMode]);

  const go = (href: string) => () => {
    setOpen(false);
    router.push(href);
  };

  const commands: Item[] = useMemo(() => {
    const nav: [string, string, React.ReactNode][] = [
      ["Dashboard", "/dashboard", Icon.dashboard],
      ["Inbox", "/inbox", Icon.inbox],
      ["Contacts", "/contacts", Icon.contacts],
      ["Pipeline", "/pipeline", Icon.pipeline],
      ["Follow-ups", "/tasks", Icon.tasks],
      ["Appointments", "/appointments", Icon.calendar],
      ["Broadcasts", "/broadcasts", Icon.broadcast],
      ["Templates & quick replies", "/templates", Icon.template],
      ["Automations", "/automations", Icon.bolt],
      ["Reports", "/reports", Icon.reports],
      ["Settings", "/settings", Icon.settings],
      ...(isOwner ? ([["Billing", "/billing", Icon.billing]] as [string, string, React.ReactNode][]) : []),
    ];
    const close = () => setOpen(false);
    return [
      ...nav.map(([t, href, icon]) => ({ group: "Go to", key: "nav" + href, icon, title: t, run: go(href) })),
      { group: "Actions", key: "a-unread", icon: Icon.inbox, title: "Show unread conversations", run: go("/inbox?f=unread") },
      { group: "Actions", key: "a-waiting", icon: Icon.clock, title: "Show customers waiting for a reply", run: go("/inbox?f=waiting") },
      { group: "Actions", key: "a-contact", icon: Icon.plus, title: "Add a contact", run: go("/contacts?panel=add") },
      { group: "Actions", key: "a-import", icon: Icon.download, title: "Import contacts from CSV", run: go("/contacts?panel=import") },
      { group: "Actions", key: "a-export", icon: Icon.download, title: "Export all contacts (CSV)", run: () => { close(); window.location.href = "/api/contacts/export"; } },
      { group: "Actions", key: "a-overdue", icon: Icon.tasks, title: "Overdue follow-ups", run: go("/tasks") },
      { group: "Appearance", key: "t-light", icon: Icon.sun, title: "Light theme", run: () => { setThemePref("light"); close(); } },
      { group: "Appearance", key: "t-dark", icon: Icon.moon, title: "Dark theme", run: () => { setThemePref("dark"); close(); } },
      { group: "Appearance", key: "t-auto", icon: Icon.settings, title: "Match system theme", run: () => { setThemePref("system"); close(); } },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner]);

  const items: Item[] = useMemo(() => {
    const t = term.toLowerCase();
    const cmd = commands.filter((c) => !t || c.title.toLowerCase().includes(t));
    if (commandMode || term.length < 2) return cmd;
    const out: Item[] = [];
    const r = res;
    r?.contacts.forEach((c) =>
      out.push({
        group: "Contacts",
        key: "c" + c.id,
        icon: <span className="avatar xs">{initials(c.name || c.phone)}</span>,
        title: c.name || fmtPhone(c.phone),
        sub: [fmtPhone(c.phone), c.company, c.email].filter(Boolean).join(" · "),
        run: go(`/inbox?c=${c.id}`),
      })
    );
    r?.messages.forEach((m) =>
      out.push({
        group: "Messages",
        key: "m" + m.id,
        icon: Icon.message,
        title: m.contact.name || fmtPhone(m.contact.phone),
        sub: `${m.kind === "note" ? "Note" : m.direction === "in" ? "Customer" : "You"} · ${fmtTime(m.createdAt)} · ${snippet(m.body, term)}`,
        run: go(`/inbox?c=${m.contact.id}&find=${encodeURIComponent(term)}`),
      })
    );
    r?.templates.forEach((x) =>
      out.push({ group: "Templates", key: "t" + x.id, icon: Icon.template, title: x.name, sub: x.body.slice(0, 90), run: go("/templates") })
    );
    r?.broadcasts.forEach((b) =>
      out.push({ group: "Broadcasts", key: "b" + b.id, icon: Icon.broadcast, title: b.name, sub: `${b.status} · ${b.total} recipients`, run: go(`/broadcasts/${b.id}`) })
    );
    r?.tasks.forEach((x) =>
      out.push({
        group: "Follow-ups",
        key: "k" + x.id,
        icon: Icon.tasks,
        title: x.title,
        sub: `${x.contact.name || fmtPhone(x.contact.phone)} · due ${fmtTime(x.dueAt)}${x.done ? " · done" : ""}`,
        run: go(`/inbox?c=${x.contact.id}`),
      })
    );
    return [...out, ...cmd.slice(0, 4)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res, term, commandMode, commands]);

  useEffect(() => setSel(0), [q, res]);
  useEffect(() => {
    listRef.current?.querySelector(".cmdk-item.on")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(items.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[sel]?.run();
    }
  };

  let lastGroup = "";
  const nothing = !loading && term.length >= 2 && !commandMode && items.length === 0;
  return (
    <div className="cmdk-bg" onMouseDown={() => setOpen(false)}>
      <div className="cmdk" role="dialog" aria-label="Search" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <div className="cmdk-input">
          {Icon.search}
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search contacts, messages, templates… or type > for commands"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
          />
          {loading && <span className="faint small">Searching…</span>}
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-list" id="cmdk-list" role="listbox" ref={listRef}>
          {nothing && <div className="empty">No results for “{term}”.</div>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup;
            lastGroup = it.group;
            return (
              <div key={it.key}>
                {head && <div className="cmdk-group">{it.group}</div>}
                <div
                  className={`cmdk-item ${i === sel ? "on" : ""}`}
                  role="option"
                  aria-selected={i === sel}
                  onMouseMove={() => setSel(i)}
                  onClick={it.run}
                >
                  <span className="ic">{it.icon}</span>
                  <div className="tx">
                    <div className="t"><Hl text={it.title} q={term} /></div>
                    {it.sub && <div className="s"><Hl text={it.sub} q={term} /></div>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="cmdk-foot">
          <span><kbd>↑</kbd> <kbd>↓</kbd> to move</span>
          <span><kbd>Enter</kbd> to open</span>
          <span><kbd>&gt;</kbd> commands</span>
        </div>
      </div>
    </div>
  );
}
