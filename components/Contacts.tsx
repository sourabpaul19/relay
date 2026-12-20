"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import type { ContactFilters } from "@/lib/contactFilters";
import { fmtMoney, fmtPhone, fmtTime, initials } from "@/lib/util";
import { Icon } from "./Icons";

type Row = {
  id: string;
  name: string;
  phone: string;
  email: string;
  company: string;
  tags: string[];
  stage: { name: string; color: string } | null;
  assignee: string | null;
  optedOut: boolean;
  status: string;
  dealValue: number;
  lastMessageAt: string | null;
  createdAt: string;
};
type Stage = { id: string; name: string; color: string };
type Member = { id: string; name: string };

type Props = {
  contacts: Row[];
  filters: ContactFilters;
  page: number;
  pageSize: number;
  matching: number;
  total: number;
  optedOut: number;
  stages: Stage[];
  members: Member[];
  tags: { tag: string; n: number }[];
  canAdmin: boolean;
  initialPanel: "" | "add" | "import";
};

const SORTS: [string, string][] = [
  ["", "Recent activity"],
  ["created", "Newest added"],
  ["oldest", "Oldest added"],
  ["name", "Name A–Z"],
  ["deal", "Deal value"],
];
const LABELS: Record<string, Record<string, string>> = {
  status: { open: "Open", pending: "Pending", closed: "Closed" },
  consent: { subscribed: "Subscribed", optedout: "Opted out" },
  activity: { "7d": "Active in last 7 days", "30d": "Active in last 30 days", inactive30: "Inactive 30+ days", never: "Never messaged" },
  created: { "7d": "Added in last 7 days", "30d": "Added in last 30 days", "90d": "Added in last 90 days" },
};

export default function Contacts(props: Props) {
  const { contacts, filters, page, pageSize, matching, total, optedOut, stages, members, tags, canAdmin } = props;
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  const [panel, setPanel] = useState<"" | "add" | "import">(props.initialPanel);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [csv, setCsv] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [bulk, setBulk] = useState({ action: "", value: "" });
  const [busy, setBusy] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  // Query string for the current filters (page excluded), shared with export and bulk actions.
  const filterQs = (over: Partial<ContactFilters> = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filters, ...over })) if (v) p.set(k, v);
    return p.toString();
  };

  function setFilters(over: Partial<ContactFilters>, pageNo = 1) {
    const qs = new URLSearchParams(filterQs(over));
    if (pageNo > 1) qs.set("page", String(pageNo));
    setSelected(new Set());
    setAllMatching(false);
    startTransition(() => router.replace(`${pathname}${qs.size ? "?" + qs : ""}`, { scroll: false }));
  }

  // Debounced search box → URL.
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => setFilters({ q: q.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    if (!more) return;
    const close = (e: MouseEvent) => !moreRef.current?.contains(e.target as Node) && setMore(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [more]);

  // Selection resets whenever the visible rows change.
  useEffect(() => {
    setSelected(new Set());
    setAllMatching(false);
  }, [contacts]);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    const form = e.currentTarget;
    try {
      await api("/api/contacts", "POST", Object.fromEntries(new FormData(form)));
      form.reset();
      setMsg("Contact added.");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function importCsv() {
    setErr("");
    try {
      const r = await api<{ created: number; updated: number; skipped: number }>("/api/contacts/import", "POST", { csv });
      setMsg(`Imported: ${r.created} new, ${r.updated} updated, ${r.skipped} skipped (invalid number).`);
      setCsv("");
      setPanel("");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function remove(id: string, name: string) {
    if (!confirm(`Delete ${name || "this contact"} and their whole conversation? This can't be undone.`)) return;
    try {
      await api(`/api/contacts/${id}`, "DELETE");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const count = allMatching ? matching : selected.size;
  async function runBulk() {
    if (!bulk.action) return;
    const needsValue = ["addTag", "removeTag", "assign", "stage", "status"].includes(bulk.action);
    if (needsValue && !bulk.value) return setErr("Choose a value for the bulk action.");
    if (bulk.action === "delete" && !confirm(`Delete ${count} contact${count === 1 ? "" : "s"} and all their messages? This can't be undone.`)) return;
    setErr("");
    setBusy(true);
    try {
      const r = await api<{ updated: number }>(
        "/api/contacts/bulk",
        "POST",
        allMatching ? { action: bulk.action, value: bulk.value, filter: filterQs() } : { action: bulk.action, value: bulk.value, ids: [...selected] }
      );
      setMsg(`Done: ${r.updated} contact${r.updated === 1 ? "" : "s"} updated.`);
      setBulk({ action: "", value: "" });
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const pageIds = contacts.map((c) => c.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggleAll = () => {
    setAllMatching(false);
    setSelected(allOnPage ? new Set() : new Set(pageIds));
  };
  const toggle = (id: string) => {
    setAllMatching(false);
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setSelected(s);
  };

  const pills: [string, Partial<ContactFilters>][] = [];
  if (filters.q) pills.push([`“${filters.q}”`, { q: "" }]);
  if (filters.tag) pills.push([`Tag: ${filters.tag}`, { tag: "" }]);
  if (filters.stage) pills.push([`Stage: ${filters.stage === "none" ? "None" : stages.find((s) => s.id === filters.stage)?.name ?? "?"}`, { stage: "" }]);
  if (filters.owner) pills.push([`Owner: ${filters.owner === "none" ? "Unassigned" : members.find((m) => m.id === filters.owner)?.name ?? "?"}`, { owner: "" }]);
  for (const k of ["status", "consent", "activity", "created"] as const) {
    if (filters[k]) pills.push([LABELS[k][filters[k]] ?? filters[k], { [k]: "" }]);
  }
  const moreCount = (["status", "consent", "activity", "created"] as const).filter((k) => filters[k]).length;
  const pages = Math.max(1, Math.ceil(matching / pageSize));
  const exportHref = `/api/contacts/export${filterQs() ? "?" + filterQs() : ""}`;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Contacts</h1>
          <p className="muted">
            {total.toLocaleString("en-IN")} contacts · {optedOut.toLocaleString("en-IN")} opted out
          </p>
        </div>
        <span className="spacer" />
        {canAdmin && (
          <a className="btn" href={exportHref} download title={pills.length ? "Export the contacts matching your filters" : "Export all contacts"}>
            {Icon.download} Export{pills.length ? " filtered" : ""}
          </a>
        )}
        {canAdmin && <button className="btn" onClick={() => setPanel(panel === "import" ? "" : "import")}>Import CSV</button>}
        <button className="btn btn-primary" onClick={() => setPanel(panel === "add" ? "" : "add")}>{Icon.plus} Add contact</button>
      </div>

      {msg && <div className="success" style={{ marginBottom: 12 }}>{msg}</div>}
      {err && <div className="error" style={{ marginBottom: 12 }}>{err}</div>}

      {panel === "add" && (
        <form className="card stack" onSubmit={add} style={{ marginBottom: 16 }}>
          <div className="grid3">
            <label className="field">WhatsApp number *<input className="input" name="phone" placeholder="+91 98123 45678" required autoFocus /></label>
            <label className="field">Name<input className="input" name="name" /></label>
            <label className="field">Company<input className="input" name="company" /></label>
            <label className="field">Email<input className="input" name="email" type="email" /></label>
            <label className="field">Tags (comma separated)<input className="input" name="tags" placeholder="vip, newsletter" /></label>
          </div>
          <div className="row">
            <span className="muted small">Only message contacts who agreed to hear from you on WhatsApp.</span>
            <span className="spacer" />
            <button type="button" className="btn btn-ghost" onClick={() => setPanel("")}>Cancel</button>
            <button className="btn btn-primary">Save contact</button>
          </div>
        </form>
      )}

      {panel === "import" && (
        <div className="card stack" style={{ marginBottom: 16 }}>
          <p className="muted">
            Columns: <span className="mono">phone, name, email, company, tags</span>. Separate multiple tags with{" "}
            <span className="mono">;</span>. A header row is optional. Existing numbers get merged.
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setCsv(await f.text());
            }}
          />
          <textarea
            className="textarea mono"
            rows={6}
            placeholder={"phone,name,email,company,tags\n+919812345678,Asha Rao,asha@example.com,Rao Designs,vip;newsletter"}
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
          />
          <div className="row">
            <span className="spacer" />
            <button className="btn btn-ghost" onClick={() => setPanel("")}>Cancel</button>
            <button className="btn btn-primary" disabled={!csv.trim()} onClick={importCsv}>Import</button>
          </div>
        </div>
      )}

      {/* -------- Toolbar -------- */}
      <div className="toolbar">
        <div className="input-icon">
          {Icon.search}
          <input className="input" placeholder="Search name, number, email, company, notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search contacts" />
        </div>
        <select className="select" value={filters.tag} onChange={(e) => setFilters({ tag: e.target.value })} aria-label="Tag">
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t.tag} value={t.tag}>{t.tag} ({t.n})</option>
          ))}
        </select>
        <select className="select" value={filters.stage} onChange={(e) => setFilters({ stage: e.target.value })} aria-label="Stage">
          <option value="">All stages</option>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="none">No stage</option>
        </select>
        <select className="select" value={filters.owner} onChange={(e) => setFilters({ owner: e.target.value })} aria-label="Owner">
          <option value="">Any owner</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          <option value="none">Unassigned</option>
        </select>
        <div style={{ position: "relative" }} ref={moreRef}>
          <button className="btn filter-btn" onClick={() => setMore(!more)} aria-expanded={more}>
            {Icon.filter} More filters {moreCount > 0 && <span className="n">{moreCount}</span>}
          </button>
          {more && (
            <div className="pop">
              {(["status", "consent", "activity", "created"] as const).map((k) => (
                <label key={k} className="field">
                  {{ status: "Conversation status", consent: "WhatsApp consent", activity: "Last message", created: "Date added" }[k]}
                  <select className="select" value={filters[k]} onChange={(e) => setFilters({ [k]: e.target.value })}>
                    <option value="">Any</option>
                    {Object.entries(LABELS[k]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}
        </div>
        <span className="spacer" />
        <label className="row small muted" style={{ gap: 6 }}>
          Sort
          <select className="select" value={filters.sort} onChange={(e) => setFilters({ sort: e.target.value })} aria-label="Sort">
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>

      {pills.length > 0 && (
        <div className="row wrap" style={{ marginBottom: 12 }}>
          <span className="small muted">{matching.toLocaleString("en-IN")} match{matching === 1 ? "" : "es"}</span>
          <div className="pills">
            {pills.map(([label, clear]) => (
              <span key={label} className="pill">
                {label}
                <button onClick={() => { if ("q" in clear) setQ(""); setFilters(clear); }} aria-label={`Remove filter ${label}`}>×</button>
              </span>
            ))}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => { setQ(""); startTransition(() => router.replace(pathname)); }}>Clear all</button>
        </div>
      )}

      {allOnPage && !allMatching && matching > contacts.length && (
        <div className="notice" style={{ marginBottom: 10 }}>
          All {contacts.length} contacts on this page are selected.{" "}
          <button className="btn btn-ghost btn-sm" onClick={() => setAllMatching(true)}>
            Select all {matching.toLocaleString("en-IN")} matching contacts
          </button>
        </div>
      )}

      <div className="table-wrap" style={{ opacity: pending ? 0.6 : 1, transition: "opacity .15s" }}>
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Select all on this page" />
              </th>
              <th>Name</th>
              <th>WhatsApp</th>
              <th>Stage</th>
              <th>Tags</th>
              <th>Owner</th>
              <th className="r">Deal</th>
              <th>Last message</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.id} className={selected.has(c.id) || allMatching ? "sel" : ""}>
                <td>
                  <input type="checkbox" checked={selected.has(c.id) || allMatching} onChange={() => toggle(c.id)} aria-label={`Select ${c.name || c.phone}`} />
                </td>
                <td>
                  <div className="row">
                    <div className="avatar sm">{initials(c.name || c.phone)}</div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{c.name || "—"}</div>
                      <div className="faint small">{[c.company, c.email].filter(Boolean).join(" · ")}</div>
                    </div>
                  </div>
                </td>
                <td className="mono" style={{ whiteSpace: "nowrap" }}>
                  {fmtPhone(c.phone)} {c.optedOut && <span className="badge red">Opted out</span>}
                </td>
                <td>
                  {c.stage ? (
                    <span className="row small" style={{ whiteSpace: "nowrap" }}><span className="dot" style={{ background: c.stage.color }} />{c.stage.name}</span>
                  ) : (
                    <span className="faint">—</span>
                  )}
                </td>
                <td>
                  <div className="row wrap" style={{ gap: 4 }}>
                    {c.tags.map((t) => (
                      <button key={t} className="chip" style={{ cursor: "pointer" }} onClick={() => setFilters({ tag: t })} title={`Show contacts tagged ${t}`}>
                        {t}
                      </button>
                    ))}
                  </div>
                </td>
                <td className="small">{c.assignee ?? <span className="faint">—</span>}</td>
                <td className="small r num">{c.dealValue ? fmtMoney(c.dealValue) : <span className="faint">—</span>}</td>
                <td className="small faint" suppressHydrationWarning>{fmtTime(c.lastMessageAt) || "Never"}</td>
                <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                  <Link className="btn btn-sm" href={`/inbox?c=${c.id}`}>Message</Link>{" "}
                  {canAdmin && (
                    <button className="btn btn-sm btn-ghost btn-danger" onClick={() => remove(c.id, c.name)}>Delete</button>
                  )}
                </td>
              </tr>
            ))}
            {contacts.length === 0 && (
              <tr>
                <td colSpan={9} className="empty">
                  <div className="empty-icon">🔎</div>
                  {pills.length ? "No contacts match these filters." : "No contacts yet. Add one or import a CSV."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <span className="num">
          {matching ? `${((page - 1) * pageSize + 1).toLocaleString("en-IN")}–${Math.min(page * pageSize, matching).toLocaleString("en-IN")} of ${matching.toLocaleString("en-IN")}` : "0 contacts"}
        </span>
        <button className="btn btn-sm" disabled={page <= 1 || pending} onClick={() => setFilters({}, page - 1)}>← Previous</button>
        <button className="btn btn-sm" disabled={page >= pages || pending} onClick={() => setFilters({}, page + 1)}>Next →</button>
      </div>

      {count > 0 && (
        <div className="bulk-bar" role="region" aria-label="Bulk actions">
          <b>{count.toLocaleString("en-IN")} selected</b>
          <select className="select" value={bulk.action} onChange={(e) => setBulk({ action: e.target.value, value: "" })} aria-label="Bulk action">
            <option value="">Choose action…</option>
            <option value="addTag">Add tag</option>
            <option value="removeTag">Remove tag</option>
            <option value="assign">Assign owner</option>
            <option value="stage">Move to stage</option>
            <option value="status">Set conversation status</option>
            <option value="optOut">Mark opted out</option>
            {canAdmin && <option value="optIn">Mark subscribed</option>}
            {canAdmin && <option value="delete">Delete</option>}
          </select>
          {(bulk.action === "addTag" || bulk.action === "removeTag") && (
            <>
              <input className="input" list="bulk-tags" placeholder="tag" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} aria-label="Tag" />
              <datalist id="bulk-tags">{tags.map((t) => <option key={t.tag} value={t.tag} />)}</datalist>
            </>
          )}
          {bulk.action === "assign" && (
            <select className="select" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} aria-label="Owner">
              <option value="">Choose…</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              <option value="none">Unassigned</option>
            </select>
          )}
          {bulk.action === "stage" && (
            <select className="select" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} aria-label="Stage">
              <option value="">Choose…</option>
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="none">No stage</option>
            </select>
          )}
          {bulk.action === "status" && (
            <select className="select" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} aria-label="Status">
              <option value="">Choose…</option>
              <option value="open">Open</option>
              <option value="pending">Pending</option>
              <option value="closed">Closed</option>
            </select>
          )}
          <button className={`btn btn-sm ${bulk.action === "delete" ? "btn-danger" : "btn-primary"}`} disabled={!bulk.action || busy} onClick={runBulk}>
            {busy ? "Working…" : "Apply"}
          </button>
          <button className="btn btn-sm btn-ghost" style={{ color: "inherit" }} onClick={() => { setSelected(new Set()); setAllMatching(false); }}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
