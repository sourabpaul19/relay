import { handler, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";

async function own(workspaceId: string, id: string) {
  const s = await prisma.stage.findFirst({ where: { id, workspaceId } });
  if (!s) throw new HttpError(404, "Stage not found.");
  return s;
}

export const PATCH = handler(async (req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const stage = await own(workspace.id, id);
  const b = await readBody(req);

  // move: "up" | "down" swaps position with the neighbour
  if (b.move === "up" || b.move === "down") {
    const neighbour = await prisma.stage.findFirst({
      where: {
        workspaceId: workspace.id,
        position: b.move === "up" ? { lt: stage.position } : { gt: stage.position },
      },
      orderBy: { position: b.move === "up" ? "desc" : "asc" },
    });
    if (neighbour) {
      await prisma.$transaction([
        prisma.stage.update({ where: { id: stage.id }, data: { position: neighbour.position } }),
        prisma.stage.update({ where: { id: neighbour.id }, data: { position: stage.position } }),
      ]);
      await clearCache(workspace.id, "stats");
    }
    return { ok: true };
  }

  const data: { name?: string; color?: string } = {};
  if ("name" in b) data.name = str(b.name, 60) || stage.name;
  if (/^#[0-9a-f]{6}$/i.test(str(b.color))) data.color = str(b.color);
  const updated = await prisma.stage.update({ where: { id }, data });
  await clearCache(workspace.id, "stats");
  return updated;
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  await own(workspace.id, id);
  await prisma.stage.delete({ where: { id } });
  await clearCache(workspace.id, "stats");
  return { ok: true };
});
