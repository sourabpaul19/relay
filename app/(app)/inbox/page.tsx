import type { Metadata } from "next";
import Inbox from "@/components/Inbox";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLive } from "@/lib/whatsapp";
import { workspaceTags } from "@/lib/tags";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { workspace, user } = await requirePage();
  const sp = await searchParams;
  const [members, stages, templates, quickReplies, tags] = await Promise.all([
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.stage.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { position: "asc" },
      select: { id: true, name: true, color: true },
    }),
    prisma.template.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true, body: true, language: true, status: true, headerType: true, headerText: true, footer: true },
    }),
    prisma.quickReply.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { shortcut: "asc" },
      select: { id: true, shortcut: true, body: true },
    }),
    workspaceTags(workspace.id),
  ]);
  const live = isLive(workspace);
  return (
    <Inbox
      me={user.id}
      members={members.map((m) => m.user)}
      stages={stages}
      tags={tags.map((t) => t.tag).sort()}
      templates={live ? templates.filter((t) => t.status === "APPROVED") : templates}
      quickReplies={quickReplies}
      sandbox={!live}
      initialId={sp.c ?? null}
    />
  );
}
