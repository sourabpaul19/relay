// CSV download for one report section: ?type=daily|team|broadcasts|automations|hours|tags|pipeline (+ range params).
import { handler } from "@/lib/api";
import { requireApi } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { buildReport, resolveRange } from "@/lib/reports";
import { csvResponse } from "@/lib/csv";

const pct = (v: number | null) => (v == null ? "" : (v * 100).toFixed(1));
const mins = (s: number | null) => (s == null ? "" : (s / 60).toFixed(1));
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const GET = handler(async (req) => {
  const { workspace } = await requireApi();
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") || "daily";
  const range = resolveRange((k) => sp.get(k), workspace.timezone);
  const d = await buildReport(workspace, range);
  let rows: unknown[][];
  switch (type) {
    case "daily":
      rows = [["date", "received", "sent"], ...d.series.map((s) => [s.day, s.inbound, s.outbound])];
      break;
    case "team":
      rows = [
        ["member", "replies", "conversations", "median_first_response_min", "replied_within_15_min_pct", "open_assigned_now"],
        ...d.team.map((t) => [t.name, t.replies, t.conversations, mins(t.medianSecs), pct(t.within15), t.open]),
      ];
      break;
    case "broadcasts":
      rows = [
        ["broadcast", "template", "date", "status", "recipients", "sent", "delivered", "read", "replied", "failed", "delivered_pct", "read_pct", "reply_pct"],
        ...d.broadcasts.map((b) => [
          b.name, b.template, b.when ?? "", b.status, b.total, b.sent, b.delivered, b.read, b.replied, b.failed,
          pct(b.total ? b.delivered / b.total : null), pct(b.total ? b.read / b.total : null), pct(b.total ? b.replied / b.total : null),
        ]),
      ];
      break;
    case "automations":
      rows = [["automation", "trigger", "enabled", "messages_sent", "contacts_reached"], ...d.automations.map((a) => [a.name, a.trigger, a.enabled ? "yes" : "no", a.messages, a.contacts])];
      break;
    case "hours":
      rows = [["weekday", ...Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`)], ...d.heatmap.map((r, i) => [DOW[i], ...r])];
      break;
    case "tags":
      rows = [["tag", "contacts"], ...d.tags.map((t) => [t.tag, t.n])];
      break;
    case "pipeline":
      rows = [["stage", "contacts", "deal_value"], ...d.pipeline.map((p) => [p.name, p.count, p.value])];
      break;
    default:
      throw new HttpError(400, "Unknown report.");
  }
  return csvResponse(rows, `relay-${type}-${range.from}-to-${range.to}.csv`);
});
