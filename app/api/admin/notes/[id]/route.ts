import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireSuperAdmin } from "@/lib/auth";
import { adminLog } from "@/lib/admin";

export const DELETE = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const note = await prisma.accountNote.findUnique({ where: { id }, include: { account: { select: { name: true } } } });
  if (!note) throw new HttpError(404, "Note not found.");
  await prisma.accountNote.delete({ where: { id } });
  await adminLog(
    s.user,
    { action: "admin.note_deleted", targetType: "account", targetId: note.accountId, targetLabel: note.account.name, detail: note.body.slice(0, 120) },
    req
  );
  return { ok: true };
});
