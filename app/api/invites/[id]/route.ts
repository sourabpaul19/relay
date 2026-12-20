import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const res = await prisma.invite.deleteMany({ where: { id, workspaceId: workspace.id, acceptedAt: null } });
  if (!res.count) throw new HttpError(404, "Invite not found.");
  return { ok: true };
});
