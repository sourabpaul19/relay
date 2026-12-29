import { handler } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";

// Removes the template from this CRM only (it stays in Meta's WhatsApp Manager).
export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const res = await prisma.template.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!res.count) throw new HttpError(404, "Template not found.");
  await clearCache(workspace.id, "stats"); // its broadcasts go with it
  return { ok: true };
});
