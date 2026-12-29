// Workspace analytics for the dashboard. All day buckets use the workspace's timezone.
import { cached } from "./cache";
import { prisma } from "./db";

export const RANGES = [7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];

export type DayPoint = { day: string; inbound: number; outbound: number };
export type Kpi = { current: number | null; previous: number | null };
export type AgentRow = { id: string; name: string; replies: number; medianSecs: number | null; open: number };
export type StageRow = { id: string; name: string; color: string; count: number; value: number };

const DAY = 86400000;

function dayKeys(days: number, tz: string): string[] {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) out.push(fmt.format(new Date(Date.now() - i * DAY)));
  return out;
}

async function medianResponse(workspaceId: string, from: Date, to: Date): Promise<number | null> {
  const r = await prisma.$queryRaw<{ m: number | null }[]>`
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY "responseTimeSecs")::float AS m
    FROM "Message"
    WHERE "workspaceId" = ${workspaceId} AND "responseTimeSecs" IS NOT NULL
      AND "createdAt" >= ${from} AND "createdAt" < ${to}`;
  return r[0]?.m ?? null;
}

async function conversations(workspaceId: string, from: Date, to: Date): Promise<number> {
  const r = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(DISTINCT "contactId") AS n FROM "Message"
    WHERE "workspaceId" = ${workspaceId} AND direction = 'in' AND "createdAt" >= ${from} AND "createdAt" < ${to}`;
  return Number(r[0]?.n ?? 0);
}

/**
 * One minute, although every message clears it: the ranges end "now", so the numbers drift even
 * when nothing is written.
 */
const DASHBOARD_TTL = 60;

export async function dashboard(workspace: { id: string; timezone: string }, days: RangeDays) {
  return cached(workspace.id, "stats", `dashboard:${days}:${workspace.timezone || "UTC"}`, DASHBOARD_TTL, () => loadDashboard(workspace, days));
}

async function loadDashboard(workspace: { id: string; timezone: string }, days: RangeDays) {
  const ws = workspace.id;
  const tz = workspace.timezone || "UTC";
  const now = new Date();
  const from = new Date(now.getTime() - days * DAY);
  const prevFrom = new Date(from.getTime() - days * DAY);

  const [daily, convNow, convPrev, newNow, newPrev, medNow, medPrev, waiting, oldestWaiting, agentStats, members, openByAgent, stages, byStage] =
    await Promise.all([
      prisma.$queryRaw<{ day: string; direction: string; n: bigint }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, direction, COUNT(*) AS n
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND kind <> 'note' AND "createdAt" >= ${new Date(from.getTime() - DAY)}
        GROUP BY 1, 2`,
      conversations(ws, from, now),
      conversations(ws, prevFrom, from),
      prisma.contact.count({ where: { workspaceId: ws, createdAt: { gte: from } } }),
      prisma.contact.count({ where: { workspaceId: ws, createdAt: { gte: prevFrom, lt: from } } }),
      medianResponse(ws, from, now),
      medianResponse(ws, prevFrom, from),
      prisma.contact.count({ where: { workspaceId: ws, waitingSince: { not: null }, status: { not: "closed" } } }),
      prisma.contact.findFirst({
        where: { workspaceId: ws, waitingSince: { not: null }, status: { not: "closed" } },
        orderBy: { waitingSince: "asc" },
        select: { waitingSince: true },
      }),
      prisma.$queryRaw<{ senderId: string; replies: bigint; m: number | null }[]>`
        SELECT "senderId", COUNT(*) AS replies,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY "responseTimeSecs")::float AS m
        FROM "Message"
        WHERE "workspaceId" = ${ws} AND direction = 'out' AND kind <> 'note' AND "senderId" IS NOT NULL
          AND "broadcastId" IS NULL AND "automationId" IS NULL AND "createdAt" >= ${from}
        GROUP BY "senderId"`,
      prisma.membership.findMany({ where: { workspaceId: ws }, include: { user: { select: { id: true, name: true } } } }),
      prisma.contact.groupBy({
        by: ["assigneeId"],
        where: { workspaceId: ws, status: { not: "closed" }, assigneeId: { not: null } },
        _count: { _all: true },
      }),
      prisma.stage.findMany({ where: { workspaceId: ws }, orderBy: { position: "asc" } }),
      prisma.contact.groupBy({
        by: ["stageId"],
        where: { workspaceId: ws },
        _count: { _all: true },
        _sum: { dealValue: true },
      }),
    ]);

  const map = new Map<string, DayPoint>();
  for (const d of dayKeys(days, tz)) map.set(d, { day: d, inbound: 0, outbound: 0 });
  for (const r of daily) {
    const p = map.get(r.day);
    if (p) p[r.direction === "in" ? "inbound" : "outbound"] = Number(r.n);
  }

  const stat = new Map(agentStats.map((a) => [a.senderId, a]));
  const open = new Map(openByAgent.map((o) => [o.assigneeId, o._count._all]));
  const agents: AgentRow[] = members
    .map((m) => ({
      id: m.user.id,
      name: m.user.name,
      replies: Number(stat.get(m.user.id)?.replies ?? 0),
      medianSecs: stat.get(m.user.id)?.m ?? null,
      open: open.get(m.user.id) ?? 0,
    }))
    .sort((a, b) => b.replies - a.replies);

  const sm = new Map(byStage.map((s) => [s.stageId, s]));
  const pipeline: StageRow[] = stages.map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    count: sm.get(s.id)?._count._all ?? 0,
    value: sm.get(s.id)?._sum.dealValue ?? 0,
  }));

  return {
    days,
    series: Array.from(map.values()),
    kpis: {
      conversations: { current: convNow, previous: convPrev } as Kpi,
      newContacts: { current: newNow, previous: newPrev } as Kpi,
      medianResponse: { current: medNow, previous: medPrev } as Kpi,
    },
    waiting: { count: waiting, oldest: oldestWaiting?.waitingSince?.toISOString() ?? null },
    agents,
    pipeline,
  };
}

export type DashboardData = Awaited<ReturnType<typeof dashboard>>;
