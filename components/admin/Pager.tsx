import Link from "next/link";
import { withParams } from "@/lib/adminFormat";

/** Server-rendered pagination: "Showing 51–100 of 240" with previous / next links. */
export default function Pager({ base, params, page, size, total }: { base: string; params: Record<string, string | undefined>; page: number; size: number; total: number }) {
  if (total <= size && page === 1) return total ? <div className="pager">{total} in total</div> : null;
  const last = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  return (
    <div className="pager">
      Showing {from}–{to} of {total}
      {page > 1 ? <Link className="btn btn-sm" href={withParams(base, params, { page: page - 1 === 1 ? undefined : page - 1 })}>Previous</Link> : <span className="btn btn-sm" aria-disabled="true" style={{ opacity: 0.5 }}>Previous</span>}
      {page < last ? <Link className="btn btn-sm" href={withParams(base, params, { page: page + 1 })}>Next</Link> : <span className="btn btn-sm" aria-disabled="true" style={{ opacity: 0.5 }}>Next</span>}
    </div>
  );
}

/** Link tabs that keep the other filters, e.g. account status. */
export function LinkTabs({ base, params, name, tabs }: { base: string; params: Record<string, string | undefined>; name: string; tabs: { value: string; label: string; count?: number }[] }) {
  const cur = params[name] ?? "";
  return (
    <nav className="adm-tabs">
      {tabs.map((t) => (
        <Link key={t.value} href={withParams(base, params, { [name]: t.value || undefined, page: undefined })} className={cur === t.value ? "on" : ""}>
          {t.label}
          {t.count !== undefined && <span className="n">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
