import { handler } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";

// Cancel a scheduled broadcast, or stop one that's still sending.
export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const res = await prisma.broadcast.updateMany({
    where: { id, workspaceId: workspace.id, status: { in: ["scheduled", "queued", "sending"] } },
    data: { status: "cancelled" },
  });
  if (!res.count) throw new HttpError(400, "Only scheduled or in-progress broadcasts can be cancelled.");
  await clearCache(workspace.id, "stats");
  return { ok: true };
});
