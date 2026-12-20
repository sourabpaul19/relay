import Templates from "@/components/Templates";
import { isAdmin, requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isLive } from "@/lib/whatsapp";

export const metadata = { title: "Templates" };

export default async function TemplatesPage() {
  const { workspace, membership } = await requirePage();
  const [templates, quickReplies] = await Promise.all([
    prisma.template.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, language: true, category: true, body: true, status: true, headerType: true, headerText: true, footer: true, buttons: true },
    }),
    prisma.quickReply.findMany({ where: { workspaceId: workspace.id }, orderBy: { shortcut: "asc" }, select: { id: true, shortcut: true, body: true } }),
  ]);
  return (
    <Templates
      templates={templates.map((t) => ({ ...t, buttons: safeButtons(t.buttons) }))}
      quickReplies={quickReplies}
      live={isLive(workspace)}
      canEdit={isAdmin(membership.role)}
    />
  );
}

function safeButtons(s: string): { type: string; text: string; url?: string; phone?: string }[] {
  try {
    const v = JSON.parse(s || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
