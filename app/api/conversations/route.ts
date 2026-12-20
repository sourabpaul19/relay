import type { Prisma } from "@/lib/generated/prisma/client";
import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";
import { cleanTag, parseTags } from "@/lib/util";

const ci = (q: string) => ({ contains: q, mode: "insensitive" as const });

/**
 * Conversation list. Query params:
 *   filter=open|mine|unassigned|closed   tab
 *   q=…                                   name, number, email, company or message text
 *   unread=1  waiting=1  window=1          quick filters (24h window open)
 *   stage=<id>|none  tag=<tag>  assignee=<userId>
 *   sort=recent|oldest|waiting
 */
export const GET = handler(async (req) => {
  const { workspace, user } = await requireApi();
  const u = new URL(req.url);
  const p = (k: string) => (u.searchParams.get(k) || "").trim();
  const filter = p("filter") || "open";
  const q = p("q").slice(0, 100);

  const and: Prisma.ContactWhereInput[] = [{ workspaceId: workspace.id, lastMessageAt: { not: null } }];
  if (filter === "open") and.push({ status: { not: "closed" } });
  if (filter === "mine") and.push({ assigneeId: user.id, status: { not: "closed" } });
  if (filter === "unassigned") and.push({ assigneeId: null, status: { not: "closed" } });
  if (filter === "closed") and.push({ status: "closed" });
  if (p("unread") === "1") and.push({ unread: { gt: 0 } });
  if (p("waiting") === "1") and.push({ waitingSince: { not: null } });
  if (p("window") === "1") and.push({ lastInboundAt: { gte: new Date(Date.now() - 24 * 3600_000) } });
  if (p("stage")) and.push({ stageId: p("stage") === "none" ? null : p("stage") });
  if (p("tag")) and.push({ tags: { contains: `,${cleanTag(p("tag"))},` } });
  if (p("assignee")) and.push({ assigneeId: p("assignee") });
  if (q) {
    const digits = q.replace(/[\s+()-]/g, "");
    and.push({
      OR: [
        { name: ci(q) },
        { email: ci(q) },
        { company: ci(q) },
        ...(/^\d{3,}$/.test(digits) ? [{ phone: { contains: digits } }] : []),
        { messages: { some: { body: ci(q) } } },
      ],
    });
  }

  const sort = p("sort");
  const orderBy: Prisma.ContactOrderByWithRelationInput[] =
    sort === "oldest"
      ? [{ lastMessageAt: "asc" }]
      : sort === "waiting"
        ? [{ waitingSince: { sort: "asc", nulls: "last" } }, { lastMessageAt: "desc" }]
        : [{ lastMessageAt: "desc" }];

  const openWhere = { workspaceId: workspace.id, lastMessageAt: { not: null }, status: { not: "closed" } };
  const [rows, counts] = await Promise.all([
    prisma.contact.findMany({
      where: { AND: and },
      orderBy,
      take: 200,
      select: {
        id: true,
        name: true,
        phone: true,
        lastMessagePreview: true,
        lastMessageAt: true,
        unread: true,
        status: true,
        assigneeId: true,
        tags: true,
        stageId: true,
        waitingSince: true,
      },
    }),
    prisma.contact.groupBy({ by: ["assigneeId"], where: openWhere, _count: true }),
  ]);

  // For text searches, show the latest matching message under each conversation.
  const hits = new Map<string, string>();
  if (q && rows.length) {
    const msgs = await prisma.message.findMany({
      where: { contactId: { in: rows.map((r) => r.id) }, body: ci(q) },
      orderBy: { createdAt: "desc" },
      distinct: ["contactId"],
      select: { contactId: true, body: true },
    });
    for (const m of msgs) {
      const i = m.body.toLowerCase().indexOf(q.toLowerCase());
      hits.set(m.contactId, (i > 24 ? "…" + m.body.slice(i - 24) : m.body).slice(0, 120));
    }
  }

  const open = counts.reduce((n, c) => n + c._count, 0);
  return {
    conversations: rows.map((r) => ({ ...r, tags: parseTags(r.tags), hit: hits.get(r.id) ?? null })),
    counts: {
      open,
      mine: counts.find((c) => c.assigneeId === user.id)?._count ?? 0,
      unassigned: counts.find((c) => c.assigneeId === null)?._count ?? 0,
    },
  };
});
