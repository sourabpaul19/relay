import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";

export const POST = handler(async (req) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const b = await readBody(req);
  const name = str(b.name, 60);
  if (!name) throw new HttpError(400, "Stage name is required.");
  const last = await prisma.stage.findFirst({
    where: { workspaceId: workspace.id },
    orderBy: { position: "desc" },
  });
  return prisma.stage.create({
    data: {
      workspaceId: workspace.id,
      name,
      color: /^#[0-9a-f]{6}$/i.test(str(b.color)) ? str(b.color) : "#64748b",
      position: (last?.position ?? -1) + 1,
    },
  });
});
