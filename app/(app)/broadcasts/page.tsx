import Broadcasts from "@/components/Broadcasts";
import { isAdmin, requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLive } from "@/lib/whatsapp";
import { broadcastAudience } from "@/lib/tags";
import { audienceLabels, savedAudience } from "@/lib/audience";
import { fmtPhone } from "@/lib/util";

export const metadata = { title: "Broadcasts" };

export default async function BroadcastsPage() {
  const { user, workspace, membership } = await requirePage();
  const live = isLive(workspace);
  const [broadcasts, templates, audience, stages, me] = await Promise.all([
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
    broadcastAudience(workspace.id),
    prisma.stage.findMany({ where: { workspaceId: workspace.id }, orderBy: { position: "asc" }, select: { id: true, name: true } }),
    prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { phone: true } }),
  ]);
  // Only the broadcasts shown: this uses the (broadcastId, status) index, where asking for "any
  // broadcast" read every message in the workspace.
  const stats = await prisma.message.groupBy({
    by: ["broadcastId", "status"],
    where: { workspaceId: workspace.id, broadcastId: { in: broadcasts.map((b) => b.id) } },
    _count: true,
  });

  return (
    <Broadcasts
      canSend={isAdmin(membership.role)}
      sandbox={!live}
      templates={templates}
      stages={stages}
      myPhone={fmtPhone(me.phone)}
      tagCounts={audience.tagCounts}
      broadcasts={broadcasts.map((b) => {
        const s = (status: string) =>
          stats.filter((x) => x.broadcastId === b.id && x.status === status).reduce((n, x) => n + x._count, 0);
        const read = s("read");
        const delivered = s("delivered") + read;
        return {
          id: b.id,
          name: b.name,
          template: b.template.name,
          audience: audienceLabels(savedAudience(b), stages),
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
