import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { publish } from "@/lib/events";
import { bookingDetail, initialDone, parseOffsets, sendUpdate } from "@/lib/appointments";
import { APPT_INCLUDE, assertFree, readAppt } from "@/lib/appointmentInput";

/** GET ?from=&to= (ISO) or ?contactId= */
export const GET = handler(async (req) => {
  const { workspace } = await requireApi();
  const u = new URL(req.url);
  const contactId = u.searchParams.get("contactId");
  const from = new Date(u.searchParams.get("from") || Date.now() - 86400000);
  const to = new Date(u.searchParams.get("to") || Date.now() + 60 * 86400000);
  if (isNaN(from.getTime()) || isNaN(to.getTime())) throw new HttpError(400, "Bad date range.");
  return prisma.appointment.findMany({
    where: contactId ? { workspaceId: workspace.id, contactId } : { workspaceId: workspace.id, startsAt: { gte: from, lt: to } },
    include: APPT_INCLUDE,
    orderBy: { startsAt: contactId ? "desc" : "asc" },
    take: 500,
  });
});

/** notifyCustomer: tell them on WhatsApp. allowOverlap: book even if the person is busy then. */
export const POST = handler(async (req) => {
  const { workspace, user } = await requireApi();
  const b = await readBody(req);
  const contact = await prisma.contact.findFirst({ where: { id: str(b.contactId, 100), workspaceId: workspace.id } });
  if (!contact) throw new HttpError(404, "Contact not found.");
  const data = await readAppt(b, workspace.id);
  if (data.startsAt!.getTime() < Date.now() - 60_000) throw new HttpError(400, "That time has already passed.");
  const staffId = data.staffId === undefined ? user.id : data.staffId;
  const appt = await prisma.$transaction(async (tx) => {
    if (b.allowOverlap !== true) await assertFree(tx, workspace, { staffId, startsAt: data.startsAt!, durationMin: data.durationMin ?? 30 });
    return tx.appointment.create({
      data: {
        ...data,
        title: data.title!,
        startsAt: data.startsAt!,
        staffId,
        workspaceId: workspace.id,
        contactId: contact.id,
        createdById: user.id,
        remindersDone: initialDone(data.startsAt!, parseOffsets(workspace.apptReminderOffsets)),
      },
      include: APPT_INCLUDE,
    });
  });
  await logActivity(workspace.id, contact.id, "appointment", bookingDetail("booked", appt, workspace.timezone), { userId: user.id, name: user.name });
  // The booking stands even if the message can't be sent; the app shows why.
  const customerMessage = b.notifyCustomer === true ? await sendUpdate({ ...appt, contact, workspace }, "booked") : null;
  publish({ workspaceId: workspace.id, type: "appointment", contactId: contact.id });
  return { ...appt, customerMessage };
});
