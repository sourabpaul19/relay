// Reports: everything is bucketed by calendar day in the workspace's timezone.
// Date filters compare the local date string, with a coarse UTC bound so indexes still help.
import { cached } from "./cache";
import { prisma } from "./db";
import { workspaceTags } from "./tags";

const DAY = 86400_000;
export const PRESETS = ["7", "30", "90", "custom"] as const;
export type ReportRange = { preset: string; from: string; to: string; days: number };

const ymd = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const addDays = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);

export function resolveRange(get: (k: string) => string | null | undefined, tz: string): ReportRange {
  const today = ymd(new Date(), tz);
  const preset = PRESETS.includes((get("range") ?? "") as (typeof PRESETS)[number]) ? get("range")! : "30";
  if (preset === "custom") {
    let from = get("from") ?? "";
    let to = get("to") ?? "";
    if (isYmd(from) && isYmd(to)) {
      if (from > to) [from, to] = [to, from];
      if (to > today) to = today;
      if (diffDays(from, to) > 365) from = addDays(to, -365);
      return { preset, from, to, days: diffDays(from, to) + 1 };
    }
  }
  const days = preset === "custom" ? 30 : Number(preset);
  return { preset: preset === "custom" ? "30" : preset, from: addDays(today, -(days - 1)), to: today, days };
}

export function dayList(r: ReportRange) {
  return Array.from({ length: r.days }, (_, i) => addDays(r.from, i));
}

export type TeamRow = { id: string; name: string; replies: number; conversations: number; medianSecs: number | null; within15: number | null; open: number };
export type BroadcastRow = {
  id: string; name: string; template: string; when: string | null; status: string;
  total: number; sent: number; delivered: number; read: number; failed: number; replied: number;
};

/** Whole days, so nothing drifts between writes; every message, contact or team change clears it. */
const REPORT_TTL = 300;

export async function buildReport(workspace: { id: string; timezone: string }, r: ReportRange) {
  const name = `report:${r.preset}:${r.from}:${r.to}:${workspace.timezone || "UTC"}`;
  return cached(workspace.id, "stats", name, REPORT_TTL, () => loadReport(workspace, r));
}

async function loadReport(workspace: { id: string; timezone: string }, r: ReportRange) {
  const ws = workspace.id;
  const tz = workspace.timezone || "UTC";
  // Coarse UTC bounds (±1 day covers every timezone offset).
  const lo = new Date(Date.parse(r.from + "T00:00:00Z") - DAY);
  const hi = new Date(Date.parse(r.to + "T00:00:00Z") + 2 * DAY);
  const { from, to } = r;

  const [daily, heat, statusRows, counts, convs, newContacts, resp, team, members, openByAgent, autoRows, automations, tags, stages, byStage] =
    await Promise.all([
      prisma.$queryRaw<{ day: string; direction: string; n: number }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, direction, COUNT(*)::int AS n
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND kind <> 'note' AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
        GROUP BY 1, 2`,
      prisma.$queryRaw<{ dow: number; hr: number; n: number }[]>`
        SELECT EXTRACT(ISODOW FROM ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::int AS dow,
               EXTRACT(HOUR FROM ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::int AS hr,
               COUNT(*)::int AS n
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND direction = 'in' AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
        GROUP BY 1, 2`,
      prisma.$queryRaw<{ status: string; n: number }[]>`
        SELECT status, COUNT(*)::int AS n FROM "Message"
        WHERE "workspaceId" = ${ws} AND direction = 'out' AND kind <> 'note' AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
        GROUP BY 1`,
      prisma.$queryRaw<{ team: number; automated: number; broadcast: number; notes: number }[]>`
        SELECT
          COUNT(*) FILTER (WHERE direction = 'out' AND kind <> 'note' AND "broadcastId" IS NULL AND "automationId" IS NULL)::int AS team,
          COUNT(*) FILTER (WHERE "automationId" IS NOT NULL)::int AS automated,
          COUNT(*) FILTER (WHERE "broadcastId" IS NOT NULL)::int AS broadcast,
          COUNT(*) FILTER (WHERE kind = 'note')::int AS notes
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}`,
      prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(DISTINCT "contactId")::int AS n FROM "Message"
        WHERE "workspaceId" = ${ws} AND direction = 'in' AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}`,
      prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM "Contact"
        WHERE "workspaceId" = ${ws} AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}`,
      prisma.$queryRaw<{ m: number | null; within15: number | null }[]>`
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY "responseTimeSecs")::float AS m,
               (AVG(CASE WHEN "responseTimeSecs" <= 900 THEN 1.0 ELSE 0.0 END))::float AS within15
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND "responseTimeSecs" IS NOT NULL AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}`,
      prisma.$queryRaw<{ senderId: string; replies: number; convs: number; m: number | null; within15: number | null }[]>`
        SELECT "senderId", COUNT(*)::int AS replies, COUNT(DISTINCT "contactId")::int AS convs,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY "responseTimeSecs")::float AS m,
               (AVG(CASE WHEN "responseTimeSecs" IS NULL THEN NULL WHEN "responseTimeSecs" <= 900 THEN 1.0 ELSE 0.0 END))::float AS within15
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND direction = 'out' AND kind <> 'note' AND "senderId" IS NOT NULL
          AND "broadcastId" IS NULL AND "automationId" IS NULL AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
        GROUP BY "senderId"`,
      prisma.membership.findMany({ where: { workspaceId: ws }, include: { user: { select: { id: true, name: true } } } }),
      prisma.contact.groupBy({
        by: ["assigneeId"],
        where: { workspaceId: ws, status: { not: "closed" }, assigneeId: { not: null } },
        _count: { _all: true },
      }),
      prisma.$queryRaw<{ automationId: string; n: number; contacts: number }[]>`
        SELECT "automationId", COUNT(*)::int AS n, COUNT(DISTINCT "contactId")::int AS contacts FROM "Message"
        WHERE "workspaceId" = ${ws} AND "automationId" IS NOT NULL AND "createdAt" >= ${lo} AND "createdAt" < ${hi}
          AND to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
        GROUP BY 1`,
      prisma.automation.findMany({ where: { workspaceId: ws }, select: { id: true, name: true, enabled: true, trigger: true } }),
      workspaceTags(ws, 12),
      prisma.stage.findMany({ where: { workspaceId: ws }, orderBy: { position: "asc" } }),
      prisma.contact.groupBy({ by: ["stageId"], where: { workspaceId: ws }, _count: { _all: true }, _sum: { dealValue: true } }),
    ]);

  // ---- Broadcasts sent (or scheduled) in the range ----
  const bcs = await prisma.$queryRaw<{ id: string; name: string; template: string; status: string; total: number; at: Date | null }[]>`
    SELECT b.id, b.name, t.name AS template, b.status, b.total, COALESCE(b."sentAt", b."scheduledAt", b."createdAt") AS at
    FROM "Broadcast" b JOIN "Template" t ON t.id = b."templateId"
    WHERE b."workspaceId" = ${ws}
      AND to_char((COALESCE(b."sentAt", b."scheduledAt", b."createdAt") AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') BETWEEN ${from} AND ${to}
    ORDER BY at DESC
    LIMIT 100`;
  const ids = bcs.map((b) => b.id);
  const [bStatus, bReplies] = ids.length
    ? await Promise.all([
        prisma.$queryRaw<{ id: string; status: string; n: number }[]>`
          SELECT "broadcastId" AS id, status, COUNT(*)::int AS n FROM "Message" WHERE "broadcastId" = ANY(${ids}) GROUP BY 1, 2`,
        // A reply = the recipient wrote back within 72 hours of the broadcast message.
        prisma.$queryRaw<{ id: string; n: number }[]>`
          SELECT o."broadcastId" AS id, COUNT(DISTINCT o."contactId")::int AS n
          FROM "Message" o
          JOIN "Message" i ON i."contactId" = o."contactId" AND i.direction = 'in'
            AND i."createdAt" > o."createdAt" AND i."createdAt" < o."createdAt" + interval '72 hours'
          WHERE o."broadcastId" = ANY(${ids})
          GROUP BY 1`,
      ])
    : [[], []];

  const broadcasts: BroadcastRow[] = bcs.map((b) => {
    const st = (s: string) => bStatus.filter((x) => x.id === b.id && x.status === s).reduce((n, x) => n + x.n, 0);
    const read = st("read");
    const delivered = st("delivered") + read;
    const failed = st("failed");
    const sent = st("sent") + delivered;
    return {
      id: b.id, name: b.name, template: b.template, status: b.status, when: b.at?.toISOString() ?? null,
      total: b.total, sent, delivered, read, failed, replied: bReplies.find((x) => x.id === b.id)?.n ?? 0,
    };
  });

  // ---- Shape the rest ----
  const days = dayList(r);
  const dm = new Map(days.map((d) => [d, { day: d, inbound: 0, outbound: 0 }]));
  for (const x of daily) {
    const p = dm.get(x.day);
    if (p) p[x.direction === "in" ? "inbound" : "outbound"] = x.n;
  }
  const series = [...dm.values()];

  const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const h of heat) heatmap[h.dow - 1][h.hr] = h.n;

  const status = Object.fromEntries(statusRows.map((s) => [s.status, s.n])) as Record<string, number>;
  const outTotal = statusRows.reduce((n, s) => n + s.n, 0);
  const readN = status.read ?? 0;
  const deliveredN = (status.delivered ?? 0) + readN;

  const tm = new Map(team.map((t) => [t.senderId, t]));
  const open = new Map(openByAgent.map((o) => [o.assigneeId, o._count._all]));
  const teamRows: TeamRow[] = members
    .map((m) => {
      const t = tm.get(m.user.id);
      return {
        id: m.user.id,
        name: m.user.name,
        replies: t?.replies ?? 0,
        conversations: t?.convs ?? 0,
        medianSecs: t?.m ?? null,
        within15: t?.within15 ?? null,
        open: open.get(m.user.id) ?? 0,
      };
    })
    .sort((a, b) => b.replies - a.replies);

  const am = new Map(autoRows.map((a) => [a.automationId, a]));
  const automationRows = automations
    .map((a) => ({ id: a.id, name: a.name, enabled: a.enabled, trigger: a.trigger, messages: am.get(a.id)?.n ?? 0, contacts: am.get(a.id)?.contacts ?? 0 }))
    .sort((a, b) => b.messages - a.messages);

  const sm = new Map(byStage.map((s) => [s.stageId, s]));
  const pipeline = stages.map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    count: sm.get(s.id)?._count._all ?? 0,
    value: sm.get(s.id)?._sum.dealValue ?? 0,
  }));

  const received = series.reduce((n, d) => n + d.inbound, 0);
  return {
    range: r,
    timezone: tz,
    totals: {
      conversations: convs[0]?.n ?? 0,
      newContacts: newContacts[0]?.n ?? 0,
      received,
      sent: series.reduce((n, d) => n + d.outbound, 0),
      teamReplies: counts[0]?.team ?? 0,
      automated: counts[0]?.automated ?? 0,
      broadcast: counts[0]?.broadcast ?? 0,
      notes: counts[0]?.notes ?? 0,
      medianResponse: resp[0]?.m ?? null,
      within15: resp[0]?.within15 ?? null,
      deliveryRate: outTotal ? deliveredN / outTotal : null,
      readRate: outTotal ? readN / outTotal : null,
      failed: status.failed ?? 0,
    },
    series,
    heatmap,
    team: teamRows,
    broadcasts,
    automations: automationRows,
    tags,
    pipeline,
  };
}

export type ReportData = Awaited<ReturnType<typeof buildReport>>;
