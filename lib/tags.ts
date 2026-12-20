import { prisma } from "./db";

/** Every tag used in a workspace with how many contacts carry it, most used first. */
export async function workspaceTags(workspaceId: string, limit = 300) {
  return prisma.$queryRaw<{ tag: string; n: number }[]>`
    SELECT t AS tag, count(*)::int AS n
    FROM "Contact", unnest(string_to_array("tags", ',')) AS t
    WHERE "workspaceId" = ${workspaceId} AND t <> ''
    GROUP BY t
    ORDER BY n DESC, t ASC
    LIMIT ${limit}`;
}
