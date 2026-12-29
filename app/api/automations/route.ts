import { handler, readBody } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";
import { automationData } from "./shared";

export const POST = handler(async (req) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const data = await automationData(workspace.id, await readBody(req), true);
  const created = await prisma.automation.create({
    data: { ...data, workspaceId: workspace.id } as Parameters<typeof prisma.automation.create>[0]["data"],
  });
  await clearCache(workspace.id, "stats"); // reports list automations by name
  return created;
});
