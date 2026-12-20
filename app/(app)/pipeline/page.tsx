import type { Metadata } from "next";
import Pipeline from "@/components/Pipeline";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseTags } from "@/lib/util";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage() {
  const { workspace } = await requirePage();
  const [stages, contacts] = await Promise.all([
    prisma.stage.findMany({ where: { workspaceId: workspace.id }, orderBy: { position: "asc" } }),
    prisma.contact.findMany({
      where: { workspaceId: workspace.id, stageId: { not: null } },
      orderBy: [{ dealValue: "desc" }, { updatedAt: "desc" }],
      include: { assignee: { select: { name: true } } },
      take: 3000,
    }),
  ]);
  return (
    <Pipeline
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
      deals={contacts.map((c) => ({
        id: c.id,
        name: c.name || "+" + c.phone,
        company: c.company,
        dealValue: c.dealValue,
        stageId: c.stageId!,
        tags: parseTags(c.tags),
        assignee: c.assignee?.name ?? null,
      }))}
    />
  );
}
