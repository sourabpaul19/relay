import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { publish } from "@/lib/events";
import { STATUSES, bookingDetail, initialDone, parseOffsets, sendUpdate, type ApptChange, type ApptStatus } from "@/lib/appointments";
import { APPT_INCLUDE, assertFree, readAppt } from "@/lib/appointmentInput";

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
  const a = await prisma.appointment.findFirst({ where: { id, workspaceId: workspace.id }, include: { contact: true } });
  if (!a) throw new HttpError(404, "Appointment not found.");
  const b = await readBody(req);
  const data: Awaited<ReturnType<typeof readAppt>> & {
    status?: ApptStatus;
    remindersDone?: string;
    lastRemindedAt?: null;
    reminderError?: string;
  } = await readAppt(b, workspace.id, true);
  const actor = { userId: user.id, name: user.name };
  const moved = data.startsAt && data.startsAt.getTime() !== a.startsAt.getTime();
  if (moved) {
    if (data.startsAt!.getTime() < Date.now() - 60_000) throw new HttpError(400, "That time has already passed.");
    // New time: reminders start over, and the customer has to confirm again.
    data.remindersDone = initialDone(data.startsAt!, parseOffsets(workspace.apptReminderOffsets));
    data.lastRemindedAt = null;
    data.reminderError = "";
    if (!("status" in b)) data.status = "scheduled";
  }
  if ("status" in b) {
    const s = str(b.status, 20) as ApptStatus;
    if (!STATUSES.includes(s)) throw new HttpError(400, "Unknown status.");
    data.status = s;
  }
  const after = { ...a, ...data };
  const busy = (s: string) => s === "scheduled" || s === "confirmed";
  if (!moved && !busy(a.status) && busy(after.status)) {
    // Brought back (e.g. after a cancellation): times that passed meanwhile aren't "late", they just don't apply.
    const passed = initialDone(a.startsAt, parseOffsets(workspace.apptReminderOffsets));
    data.remindersDone = parseOffsets(`${a.remindersDone},${passed}`).join(",");
  }
  // Only when the slot itself changes, so fixing a typo in the title never complains about the time.
  const newSlot = moved || after.staffId !== a.staffId || after.durationMin > a.durationMin || !busy(a.status);
  const appt = await prisma.$transaction(async (tx) => {
    if (newSlot && busy(after.status) && after.startsAt.getTime() > Date.now() && b.allowOverlap !== true) await assertFree(tx, workspace, after, id);
    return tx.appointment.update({ where: { id }, data, include: APPT_INCLUDE });
  });
  if (moved) await logActivity(workspace.id, a.contactId, "appointment", bookingDetail("moved", appt, workspace.timezone), actor);
  else if (data.status && data.status !== a.status)
    await logActivity(workspace.id, a.contactId, "appointment", `${LABEL[data.status]} “${a.title}”`, actor);
  const change: ApptChange | null =
    appt.status === "cancelled" ? (a.status !== "cancelled" ? "cancelled" : null) : moved && busy(appt.status) ? "moved" : null;
  const customerMessage =
    b.notifyCustomer === true && change && appt.startsAt.getTime() > Date.now()
      ? await sendUpdate({ ...appt, contact: a.contact, workspace }, change)
      : null;
  publish({ workspaceId: workspace.id, type: "appointment", contactId: a.contactId });
  return { ...appt, customerMessage };
});

export const DELETE = handler(async (_req, { id }) => {
  const { workspace } = await requireApi();
  const a = await prisma.appointment.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!a) throw new HttpError(404, "Appointment not found.");
  await prisma.appointment.delete({ where: { id } });
  publish({ workspaceId: workspace.id, type: "appointment", contactId: a.contactId });
  return { ok: true };
});
