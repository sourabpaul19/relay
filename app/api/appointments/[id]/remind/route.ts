import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { sendReminder } from "@/lib/appointments";

/** "Send reminder now" from the app. */
export const POST = handler(async (_req, { id }) => {
  const { workspace } = await requireApi();
  const a = await prisma.appointment.findFirst({ where: { id, workspaceId: workspace.id }, include: { contact: true, workspace: true } });
  if (!a) throw new HttpError(404, "Appointment not found.");
  if (!["scheduled", "confirmed"].includes(a.status)) throw new HttpError(400, "This appointment isn't active.");
  if (a.startsAt.getTime() < Date.now()) throw new HttpError(400, "This appointment has already started.");
  const r = await sendReminder(a);
  if (!r.ok) {
    await prisma.appointment.update({ where: { id }, data: { reminderError: r.error ?? "" } });
    throw new HttpError(400, r.error ?? "Reminder not sent.");
  }
  await prisma.appointment.update({ where: { id }, data: { lastRemindedAt: new Date(), reminderError: "" } });
  return { ok: true, how: r.how };
});
