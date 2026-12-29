import { handler, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { serializeTags } from "@/lib/util";
import { logContactChanges } from "@/lib/activity";

export const PATCH = handler(async (req, { id }) => {
  const { workspace, user } = await requireApi();
  const contact = await prisma.contact.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!contact) throw new HttpError(404, "Contact not found.");
  const b = await readBody(req);
  const data: Record<string, unknown> = {};

  for (const k of ["name", "email", "company"] as const) if (k in b) data[k] = str(b[k], 200);
  if ("notes" in b) data.notes = str(b.notes, 5000);
  if ("status" in b) {
    if (!["open", "pending", "closed"].includes(String(b.status))) throw new HttpError(400, "Bad status.");
    data.status = b.status;
  }
  if ("dealValue" in b) {
    const n = Number(b.dealValue);
    data.dealValue = Number.isFinite(n) && n >= 0 ? n : 0;
  }
  if ("optedOut" in b) data.optedOut = b.optedOut === true;
  if ("tags" in b && Array.isArray(b.tags)) data.tags = serializeTags(b.tags.map((t) => str(t, 40)));
  if ("stageId" in b) {
    if (b.stageId) {
      const s = await prisma.stage.findFirst({ where: { id: str(b.stageId), workspaceId: workspace.id } });
      if (!s) throw new HttpError(400, "Unknown stage.");
      data.stageId = s.id;
    } else data.stageId = null;
  }
  if ("assigneeId" in b) {
    if (b.assigneeId) {
      const m = await prisma.membership.findFirst({
        where: { userId: str(b.assigneeId), workspaceId: workspace.id },
      });
      if (!m) throw new HttpError(400, "That person isn't on this workspace.");
      data.assigneeId = m.userId;
    } else data.assigneeId = null;
  }

  const updated = await prisma.contact.update({ where: { id }, data });
  await clearCache(workspace.id, "contacts");
  await logContactChanges(contact, updated, { userId: user.id, name: user.name });
  return updated;
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi(["owner", "admin"]);
  const res = await prisma.contact.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!res.count) throw new HttpError(404, "Contact not found.");
  await clearCache(workspace.id, "contacts");
  return { ok: true };
});
