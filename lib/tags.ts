import { cached } from "./cache";
import { prisma } from "./db";
import { parseTags } from "./util";

/** Tags change only when contacts are edited, and each such write clears them, so 5 minutes is safe. */
const TAGS_TTL = 300;

/** Every tag used in a workspace with how many contacts carry it, most used first. */
export async function workspaceTags(workspaceId: string, limit = 300) {
  return cached(workspaceId, "contacts", `tags:${limit}`, TAGS_TTL, () => prisma.$queryRaw<{ tag: string; n: number }[]>`
    SELECT t AS tag, count(*)::int AS n
    FROM "Contact", unnest(string_to_array("tags", ',')) AS t
    WHERE "workspaceId" = ${workspaceId} AND t <> ''
    GROUP BY t
    ORDER BY n DESC, t ASC
    LIMIT ${limit}`);
}

/**
 * Who a broadcast can reach: opted-in contacts, in total and per tag. The Broadcasts page asks every
 * 4 seconds while one is sending, and sending does not change it. For display only: the API counts
 * the real audience again before it sends.
 */
export async function broadcastAudience(workspaceId: string) {
  return cached(workspaceId, "contacts", "audience", TAGS_TTL, async () => {
    const contacts = await prisma.contact.findMany({ where: { workspaceId, optedOut: false }, select: { tags: true } });
    const tagCounts: Record<string, number> = {};
    for (const c of contacts) for (const t of parseTags(c.tags)) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
    return { total: contacts.length, tagCounts };
  });
}
