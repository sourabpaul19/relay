import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { publish } from "@/lib/events";
import { STATUSES, bookingDetail, initialDone, parseOffsets, type ApptStatus } from "@/lib/appointments";
import { APPT_INCLUDE, readAppt } from "@/lib/appointmentInput";

const LABEL: Record<ApptStatus, string> = {
  scheduled: "marked as scheduled",
  confirmed: "marked as confirmed",
  reschedule: "marked as needing a new time",
  cancelled: "cancelled",
  completed: "marked as done",
  no_show: "marked as no-show",
};

export const PATCH = handler(async (req, { id }) => {
  const { workspace, user } = await requireApi();
  const a = await prisma.appointment.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!a) throw new HttpError(404, "Appointment not found.");
  const b = await readBody(req);
  const data: Record<string, unknown> = await readAppt(b, workspace.id, true);
  const actor = { userId: user.id, name: user.name };
  const moved = data.startsAt && (data.startsAt as Date).getTime() !== a.startsAt.getTime();
  if (moved) {
    if ((data.startsAt as Date).getTime() < Date.now() - 60_000) throw new HttpError(400, "That time has already passed.");
    // New time: reminders start over, and the customer has to confirm again.
    data.remindersDone = initialDone(data.startsAt as Date, parseOffsets(workspace.apptReminderOffsets));
    data.lastRemindedAt = null;
    data.reminderError = "";
    if (!("status" in b)) data.status = "scheduled";
  }
  if ("status" in b) {
    const s = str(b.status, 20) as ApptStatus;
    if (!STATUSES.includes(s)) throw new HttpError(400, "Unknown status.");
    data.status = s;
  }
  const appt = await prisma.appointment.update({ where: { id }, data, include: APPT_INCLUDE });
  if (moved) await logActivity(workspace.id, a.contactId, "appointment", bookingDetail("moved", appt, workspace.timezone), actor);
  else if (data.status && data.status !== a.status)
    await logActivity(workspace.id, a.contactId, "appointment", `${LABEL[data.status as ApptStatus]} “${a.title}”`, actor);
  publish({ workspaceId: workspace.id, type: "appointment", contactId: a.contactId });
  return appt;
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi();
  const a = await prisma.appointment.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!a) throw new HttpError(404, "Appointment not found.");
  await prisma.appointment.delete({ where: { id } });
  publish({ workspaceId: workspace.id, type: "appointment", contactId: a.contactId });
  return { ok: true };
});
