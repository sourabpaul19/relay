import { handler, readBody } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { automationData } from "../shared";

export const PATCH = handler(async (req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const a = await prisma.automation.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!a) throw new HttpError(404, "Automation not found.");
  const data = await automationData(workspace.id, await readBody(req), false);
  const updated = await prisma.automation.update({ where: { id }, data });
  await clearCache(workspace.id, "stats"); // reports list automations by name
  return updated;
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const res = await prisma.automation.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!res.count) throw new HttpError(404, "Automation not found.");
  await clearCache(workspace.id, "stats");
  return { ok: true };
});
