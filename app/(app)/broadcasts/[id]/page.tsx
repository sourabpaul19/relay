import Link from "next/link";
import { notFound } from "next/navigation";
import Pager from "@/components/admin/Pager";
import BroadcastActions from "@/components/BroadcastActions";
import BroadcastStatus from "@/components/BroadcastStatus";
import { withParams } from "@/lib/adminFormat";
import { audienceLabels, savedAudience } from "@/lib/audience";
import { isAdmin, requirePage } from "@/lib/auth";
import { RESULT_VIEWS, resendable, resultCounts, resultRows, type ResultRow, type ResultView } from "@/lib/broadcastResults";
import { prisma } from "@/lib/db";
import { fmtPhone } from "@/lib/util";
import { describeWaError } from "@/lib/waErrors";

export const metadata = { title: "Broadcast results" };

const PAGE_SIZE = 50;
const VIEW_LABEL: Record<ResultView, string> = {
  received: "Received",
  read: "Read",
  replied: "Replied",
  sent: "Not delivered yet",
  failed: "Failed",
  skipped: "Opted out",
  waiting: "Waiting",
};

export default async function BroadcastResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspace, membership } = await requirePage();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const b = await prisma.broadcast.findFirst({
    where: { id, workspaceId: workspace.id },
    include: { template: { select: { name: true } } },
  });
  if (!b) notFound();
  const view = RESULT_VIEWS.find((v) => v === sp.view) ?? "";
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const canResend = isAdmin(membership.role) && b.status === "sent";
  const [n, rows, stages, again] = await Promise.all([
    resultCounts(b.id),
    resultRows(b.id, view, page, PAGE_SIZE),
    prisma.stage.findMany({ where: { workspaceId: workspace.id }, select: { id: true, name: true } }),
    canResend ? resendable(b.id) : null,
  ]);

  const base = `/broadcasts/${b.id}`;
  const query = { view: view || undefined };
  const labels = audienceLabels(savedAudience(b), stages);
  const pct = (x: number) => (n.total ? `${Math.round((x / n.total) * 100)}% of recipients` : "—");
  const tiles: [string, number, string][] = [
    ["Recipients", n.total, labels.join(" · ") || "Everyone opted in"],
    ["Received", n.received, pct(n.received)],
    ["Read", n.read, pct(n.read)],
    ["Replied", n.replied, `${pct(n.replied)}, within 72 hours`],
  ];
  const inFlight = b.status === "queued" || b.status === "sending";

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Link href="/broadcasts" className="small">← Broadcasts</Link>
          <h1>{b.name}</h1>
          <p className="muted">Template <span className="mono">{b.template.name}</span></p>
        </div>
        <span className="spacer" />
        <div className="small" suppressHydrationWarning>
          <BroadcastStatus b={{ ...b, scheduledAt: b.scheduledAt?.toISOString() ?? null, createdAt: (b.sentAt ?? b.createdAt).toISOString() }} />
        </div>
        <BroadcastActions id={b.id} inFlight={inFlight} resendable={again?.total ?? 0} />
      </div>

      {!b.preparedAt ? (
        <div className="card empty">Results appear here once sending starts.</div>
      ) : (
        <>
          <div className="tiles">
            {tiles.map(([label, value, note]) => (
              <div key={label} className="card tile">
                <div className="tile-label">{label}</div>
                <div className="tile-value">{value.toLocaleString("en-IN")}</div>
                <div className="tile-delta">{note}</div>
              </div>
            ))}
          </div>
          <div style={{ overflowX: "auto", marginBottom: 12 }}>
            <nav className="seg" aria-label="Filter recipients">
              <Link href={base} className={view ? "" : "active"}>All {n.total}</Link>
              {RESULT_VIEWS.filter((v) => n[v] > 0 || v === view || v === "failed").map((v) => (
                <Link key={v} href={withParams(base, {}, { view: v })} className={v === view ? "active" : ""}>
                  {v === "waiting" && b.status === "cancelled" ? "Not sent" : VIEW_LABEL[v]} {n[v]}
                </Link>
              ))}
            </nav>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Result</th>
                  <th>Replied</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.contactId}>
                    <td>
                      <Link href={`/inbox?c=${r.contactId}`} style={{ fontWeight: 600 }}>{r.name || fmtPhone(r.phone)}</Link>
                      <div className="faint small">{fmtPhone(r.phone)}</div>
                    </td>
                    <td><StateBadge r={r} cancelled={b.status === "cancelled"} /></td>
                    <td>{r.replied ? <span className="badge green">Replied</span> : <span className="faint">—</span>}</td>
                    <td className="small muted" style={{ maxWidth: 420 }}>{reason(r)}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={4} className="empty">Nobody here.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager base={base} params={query} page={page} size={PAGE_SIZE} total={view ? n[view] : n.total} />
        </>
      )}
    </div>
  );
}

function reason(r: ResultRow) {
  if (r.state === "skipped") return "Opted out before their message was sent.";
  if (r.state === "failed") return describeWaError(r.error) + (r.optedOut ? " Has since opted out." : "");
  if (r.state === "waiting" && r.error) return `Trying again: ${describeWaError(r.error)}`;
  return "";
}

function StateBadge({ r, cancelled }: { r: ResultRow; cancelled: boolean }) {
  switch (r.state) {
    case "read":
      return <span className="badge green">Read</span>;
    case "delivered":
      return <span className="badge blue">Delivered</span>;
    case "sent":
      return <span className="badge">Sent</span>;
    case "failed":
      return <span className="badge red">Failed</span>;
    case "skipped":
      return <span className="badge">Opted out</span>;
    default:
      return <span className="badge amber">{cancelled ? "Not sent" : "Waiting"}</span>;
  }
}
