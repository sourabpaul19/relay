import { fmtDateTime } from "@/lib/util";

export type BroadcastProgress = { status: string; total: number; processed: number; scheduledAt: string | null; createdAt: string };

export default function BroadcastStatus({ b }: { b: BroadcastProgress }) {
  switch (b.status) {
    case "scheduled":
      return (
        <>
          <span className="badge blue">Scheduled</span>
          <div className="faint">{fmtDateTime(b.scheduledAt)}</div>
        </>
      );
    case "queued":
      return <span className="badge amber">Queued</span>;
    case "sending": {
      const p = b.total ? Math.round((b.processed / b.total) * 100) : 0;
      return (
        <div style={{ minWidth: 120 }}>
          <span className="badge amber">Sending {p}%</span>
          <div className="meter-track" style={{ marginTop: 6 }}>
            <div className="meter-fill" style={{ width: `${p}%` }} />
          </div>
        </div>
      );
    }
    case "cancelled":
      return (
        <>
          <span className="badge">Cancelled</span>
          <div className="faint">Stopped after {b.processed} of {b.total}</div>
        </>
      );
    case "failed":
      return <span className="badge red">Failed</span>;
    default:
      return <span className="faint">{fmtDateTime(b.createdAt)}</span>;
  }
}
