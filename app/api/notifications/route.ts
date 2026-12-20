// The signed-in person's notifications in the current workspace. POST marks them read.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";

export const GET = handler(async () => {
  const { workspace, user } = await requireApi();
  const where = { workspaceId: workspace.id, userId: user.id };
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { items, unread };
});

/** { ids: [...] } marks those read ({ ids, unread: true } marks them unread); { all: true } marks everything read. */
export const POST = handler(async (req) => {
  const { workspace, user } = await requireApi();
  const b = await readBody(req);
  const ids = Array.isArray(b.ids) ? b.ids.map((x) => str(x, 40)).filter(Boolean).slice(0, 100) : [];
  if (!ids.length && b.all !== true) return { updated: 0 };
  if (b.unread === true && ids.length) {
    const r = await prisma.notification.updateMany({ where: { workspaceId: workspace.id, userId: user.id, id: { in: ids } }, data: { readAt: null } });
    return { updated: r.count };
  }
  const r = await prisma.notification.updateMany({
    where: { workspaceId: workspace.id, userId: user.id, readAt: null, ...(ids.length ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  return { updated: r.count };
});
