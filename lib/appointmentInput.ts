import { str } from "./api";
import { prisma } from "./db";
import { HttpError } from "./errors";

export const APPT_INCLUDE = {
  contact: { select: { id: true, name: true, phone: true, optedOut: true, lastInboundAt: true } },
  staff: { select: { id: true, name: true } },
} as const;

export async function readAppt(b: Record<string, unknown>, workspaceId: string, partial = false) {
  const data: { title?: string; startsAt?: Date; durationMin?: number; location?: string; notes?: string; staffId?: string | null } = {};
  if (!partial || "title" in b) {
    data.title = str(b.title, 120);
    if (!data.title) throw new HttpError(400, "What is the appointment for?");
  }
  if (!partial || "startsAt" in b) {
    const d = new Date(str(b.startsAt, 40));
    if (isNaN(d.getTime())) throw new HttpError(400, "Pick a date and time.");
    data.startsAt = d;
  }
  if ("durationMin" in b) {
    const n = Number(b.durationMin);
    if (!Number.isInteger(n) || n < 5 || n > 24 * 60) throw new HttpError(400, "Duration must be between 5 minutes and 24 hours.");
    data.durationMin = n;
  }
  if ("location" in b) data.location = str(b.location, 200);
  if ("notes" in b) data.notes = str(b.notes, 1000);
  if ("staffId" in b) {
    const id = str(b.staffId, 40);
    if (id) {
      const m = await prisma.membership.findFirst({ where: { workspaceId, userId: id } });
      if (!m) throw new HttpError(400, "That person isn't on this workspace.");
    }
    data.staffId = id || null;
  }
  return data;
}

