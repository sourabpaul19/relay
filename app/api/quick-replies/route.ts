import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";

export const GET = handler(async () => {
  const { workspace } = await requireApi();
  return {
    quickReplies: await prisma.quickReply.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { shortcut: "asc" },
      select: { id: true, shortcut: true, body: true },
    }),
  };
});

export const POST = handler(async (req) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const b = await readBody(req);
  const shortcut = str(b.shortcut, 30).toLowerCase().replace(/^\//, "").replace(/[^a-z0-9_-]/g, "");
  const body = str(b.body, 4000);
  if (!shortcut) throw new HttpError(400, "Shortcut is required (letters, numbers, - and _).");
  if (!body) throw new HttpError(400, "Message is required.");
  return prisma.quickReply.create({ data: { workspaceId: workspace.id, shortcut, body } });
});
