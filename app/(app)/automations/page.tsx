import type { Metadata } from "next";
import Automations from "@/components/Automations";
import { isAdmin, requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "Automations" };

export default async function AutomationsPage() {
  const { workspace, membership } = await requirePage();
  const [automations, stages, members] = await Promise.all([
    prisma.automation.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" } }),
    prisma.stage.findMany({ where: { workspaceId: workspace.id }, orderBy: { position: "asc" }, select: { id: true, name: true } }),
    prisma.membership.findMany({ where: { workspaceId: workspace.id }, include: { user: { select: { id: true, name: true } } } }),
  ]);
  return (
    <Automations
      canEdit={isAdmin(membership.role)}
      hours={{
        timezone: workspace.timezone,
        start: workspace.hoursStart,
        end: workspace.hoursEnd,
        days: workspace.workingDays,
      }}
      stages={stages}
      members={members.map((m) => m.user)}
      automations={automations.map((a) => ({
        id: a.id,
        name: a.name,
        trigger: a.trigger,
        keywords: a.keywords,
        matchType: a.matchType,
        replyText: a.replyText,
        addTag: a.addTag,
        stageId: a.stageId,
        assignToId: a.assignToId,
        followUpHours: a.followUpHours,
        followUpTitle: a.followUpTitle,
        enabled: a.enabled,
        runs: a.runs,
      }))}
    />
  );
}
