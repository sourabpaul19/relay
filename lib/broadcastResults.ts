// What happened to each person a broadcast went to.
import { prisma } from "./db";
import { Prisma } from "./generated/prisma/client";
import { monthStart } from "./limits";

/** waiting: not sent yet, or about to be tried again. skipped: opted out before their turn. */
export type ResultState = "waiting" | "sent" | "delivered" | "read" | "failed" | "skipped";

export const RESULT_VIEWS = ["received", "read", "replied", "sent", "failed", "skipped", "waiting"] as const;
export type ResultView = (typeof RESULT_VIEWS)[number];

export type ResultRow = {
  contactId: string;
  name: string;
  phone: string;
  optedOut: boolean;
  state: ResultState;
  replied: boolean;
  error: string | null;
  at: string | null;
};

/** A temporary failure is tried again for this long at most; after that it counts as failed. */
export const RETRY_FOR_MS = 24 * 3600_000;

const NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

/** One row per recipient. A reply counts within 72 hours of the message, as in Reports. */
const rows = (broadcastId: string) => Prisma.sql`
  SELECT c.id AS "contactId", c.name, c.phone, c."optedOut", m."createdAt" AS at,
    COALESCE(m.error, r.error) AS error,
    CASE
      WHEN r.status = 'skipped' THEN 'skipped'
      WHEN r.status = 'retry' AND r."retryAt" > ${NOW} - interval '24 hours' THEN 'waiting'
      WHEN m.id IS NULL THEN CASE WHEN r.status = 'failed' THEN 'failed' ELSE 'waiting' END
      WHEN m.status = 'queued' THEN 'waiting'
      ELSE m.status
    END AS state,
    (m.id IS NOT NULL AND EXISTS (
      SELECT 1 FROM "Message" i WHERE i."contactId" = r."contactId" AND i.direction = 'in'
        AND i."createdAt" > m."createdAt" AND i."createdAt" < m."createdAt" + interval '72 hours'
    )) AS replied
  FROM "BroadcastRecipient" r
  JOIN "Contact" c ON c.id = r."contactId"
  LEFT JOIN LATERAL (
    SELECT id, status, error, "createdAt" FROM "Message"
    WHERE "broadcastId" = r."broadcastId" AND "contactId" = r."contactId"
    ORDER BY "createdAt" DESC LIMIT 1
  ) m ON true
  WHERE r."broadcastId" = ${broadcastId}`;

const VIEW: Record<ResultView, Prisma.Sql> = {
  received: Prisma.sql`state IN ('delivered', 'read')`,
  read: Prisma.sql`state = 'read'`,
  replied: Prisma.sql`replied`,
  sent: Prisma.sql`state = 'sent'`,
  failed: Prisma.sql`state = 'failed'`,
  skipped: Prisma.sql`state = 'skipped'`,
  waiting: Prisma.sql`state = 'waiting'`,
};

export async function resultCounts(broadcastId: string) {
  const [n] = await prisma.$queryRaw<(Record<ResultView, number> & { total: number })[]>`
    SELECT count(*)::int AS total, ${Prisma.join(
      RESULT_VIEWS.map((v) => Prisma.sql`count(*) FILTER (WHERE ${VIEW[v]})::int AS ${Prisma.raw(`"${v}"`)}`)
    )}
    FROM (${rows(broadcastId)}) x`;
  return n!;
}

export async function resultRows(broadcastId: string, view: ResultView | "", page: number, size: number): Promise<ResultRow[]> {
  const list = await prisma.$queryRaw<(Omit<ResultRow, "at"> & { at: Date | null })[]>`
    SELECT * FROM (${rows(broadcastId)}) x
    ${view ? Prisma.sql`WHERE ${VIEW[view]}` : Prisma.empty}
    ORDER BY name ASC, "contactId" ASC
    LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return list.map((r) => ({ ...r, at: r.at?.toISOString() ?? null }));
}

/**
 * Failed recipients that may be messaged again: not people who opted out here, or who turned off
 * marketing messages in WhatsApp (131050).
 */
const RESENDABLE = Prisma.sql`
  r.status IN ('done', 'failed', 'retry')
  AND EXISTS (SELECT 1 FROM "Contact" c WHERE c.id = r."contactId" AND NOT c."optedOut")
  AND NOT EXISTS (
    SELECT 1 FROM "Message" m WHERE m."broadcastId" = r."broadcastId" AND m."contactId" = r."contactId"
      AND (m.status <> 'failed' OR m.error LIKE '%131050%'))
  AND (r.status = 'failed' OR EXISTS (
    SELECT 1 FROM "Message" m WHERE m."broadcastId" = r."broadcastId" AND m."contactId" = r."contactId"))`;

/** How many can be sent again, and how many of those add to this month's plan usage. */
export async function resendable(broadcastId: string) {
  const [n] = await prisma.$queryRaw<{ total: number; adding: number }[]>`
    SELECT count(*)::int AS total,
      (count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM "Message" m WHERE m."broadcastId" = r."broadcastId" AND m."contactId" = r."contactId"
          AND m."createdAt" >= ${monthStart()})))::int AS adding
    FROM "BroadcastRecipient" r WHERE r."broadcastId" = ${broadcastId} AND ${RESENDABLE}`;
  return n!;
}

/** Puts the failed recipients of a finished broadcast back in line. False when it isn't finished (or was just resent). */
export async function requeueFailed(broadcastId: string) {
  return prisma.$transaction(async (tx) => {
    const ok = await tx.broadcast.updateMany({
      where: { id: broadcastId, status: "sent" },
      data: { status: "queued", lockedUntil: null },
    });
    if (!ok.count) return false;
    await tx.$executeRaw`
      UPDATE "BroadcastRecipient" r SET status = 'retry', attempts = 0, error = NULL, "retryAt" = ${NOW}
      WHERE r."broadcastId" = ${broadcastId} AND ${RESENDABLE}`;
    return true;
  });
}
