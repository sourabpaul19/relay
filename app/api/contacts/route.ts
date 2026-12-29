import { handler, readBody, str } from "@/lib/api";
import { clearCache } from "@/lib/cache";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { assertActive, assertLimit } from "@/lib/limits";
import { normalizePhone, serializeTags, validPhone } from "@/lib/util";

export const POST = handler(async (req) => {
  const { workspace, account } = await requireApi();
  assertActive(account);
  await assertLimit(account, "contacts");
  const b = await readBody(req);
  const phone = normalizePhone(str(b.phone, 30));
  if (!validPhone(phone)) {
    throw new HttpError(400, "Enter the phone number with country code, e.g. +91 98123 45678.");
  }
  const exists = await prisma.contact.findUnique({
    where: { workspaceId_phone: { workspaceId: workspace.id, phone } },
  });
  if (exists) throw new HttpError(409, "A contact with this number already exists.");
  const first = await prisma.stage.findFirst({
    where: { workspaceId: workspace.id },
    orderBy: { position: "asc" },
  });
  const tags = Array.isArray(b.tags) ? b.tags.map((t) => str(t, 40)) : str(b.tags).split(",");
  const contact = await prisma.contact.create({
    data: {
      workspaceId: workspace.id,
      phone,
      name: str(b.name, 100),
      email: str(b.email, 200),
      company: str(b.company, 100),
      tags: serializeTags(tags),
      stageId: first?.id,
    },
  });
  await clearCache(workspace.id, "contacts");
  return contact;
});
