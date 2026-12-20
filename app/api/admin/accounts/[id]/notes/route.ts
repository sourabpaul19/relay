// Platform admin: internal notes on a customer account.
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireSuperAdmin } from "@/lib/auth";
import { adminLog } from "@/lib/admin";

export const POST = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const account = await prisma.account.findUnique({ where: { id }, select: { name: true } });
  if (!account) throw new HttpError(404, "Account not found.");
  const body = str((await readBody(req)).body, 4000);
  if (!body) throw new HttpError(400, "Write a note first.");
  const note = await prisma.accountNote.create({ data: { accountId: id, authorId: s.user.id, authorName: s.user.name, body } });
  await adminLog(s.user, { action: "admin.note_added", targetType: "account", targetId: id, targetLabel: account.name, detail: body.slice(0, 120) }, req);
  return { ok: true, id: note.id };
});
