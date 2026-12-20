import Broadcasts from "@/components/Broadcasts";
import { isAdmin, requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLive } from "@/lib/whatsapp";
import { parseTags } from "@/lib/util";

export const metadata = { title: "Broadcasts" };

export default async function BroadcastsPage() {
  const { workspace, membership } = await requirePage();
  const live = isLive(workspace);
  const [broadcasts, templates, contacts, stats] = await Promise.all([
    prisma.broadcast.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      include: { template: { select: { name: true } } },
      take: 100,
    }),
    prisma.template.findMany({
      where: { workspaceId: workspace.id, ...(live ? { status: "APPROVED" } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true, body: true, language: true, headerType: true },
    }),
    prisma.contact.findMany({ where: { workspaceId: workspace.id, optedOut: false }, select: { tags: true } }),
    prisma.message.groupBy({
      by: ["broadcastId", "status"],
      where: { workspaceId: workspace.id, broadcastId: { not: null } },
      _count: true,
    }),
  ]);

  // Audience sizes per tag (opted-in contacts only)
  const tagCounts: Record<string, number> = {};
  for (const c of contacts) for (const t of parseTags(c.tags)) tagCounts[t] = (tagCounts[t] ?? 0) + 1;

  return (
    <Broadcasts
      canSend={isAdmin(membership.role)}
      sandbox={!live}
      templates={templates}
      audienceAll={contacts.length}
      tagCounts={tagCounts}
      broadcasts={broadcasts.map((b) => {
        const s = (status: string) =>
          stats.filter((x) => x.broadcastId === b.id && x.status === status).reduce((n, x) => n + x._count, 0);
        const read = s("read");
        const delivered = s("delivered") + read;
        return {
          id: b.id,
          name: b.name,
          template: b.template.name,
          tag: b.tag,
          status: b.status,
          total: b.total,
          processed: b.processed,
          scheduledAt: b.scheduledAt?.toISOString() ?? null,
          sent: s("sent") + delivered,
          delivered,
          read,
          failed: s("failed"),
          createdAt: b.createdAt.toISOString(),
        };
      })}
    />
  );
}
