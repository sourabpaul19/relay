import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";

// Sidebar badge: open conversations with unread customer messages.
export const GET = handler(async () => {
  const { workspace } = await requireApi();
  const unread = await prisma.contact.count({
    where: { workspaceId: workspace.id, unread: { gt: 0 }, status: { not: "closed" } },
  });
  return { unread };
});
