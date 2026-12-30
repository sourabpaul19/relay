import type { Metadata } from "next";
import Appointments from "@/components/Appointments";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { APPT_INCLUDE } from "@/lib/appointmentInput";
import { parseOffsets } from "@/lib/appointments";

export const metadata: Metadata = { title: "Appointments" };

export default async function AppointmentsPage() {
  const { workspace, user } = await requirePage();
  const [appointments, members, contacts] = await Promise.all([
    prisma.appointment.findMany({
      where: { workspaceId: workspace.id, startsAt: { gte: new Date(Date.now() - 14 * 86400000), lt: new Date(Date.now() + 90 * 86400000) } },
      include: APPT_INCLUDE,
      orderBy: { startsAt: "asc" },
      take: 1000,
    }),
    prisma.membership.findMany({ where: { workspaceId: workspace.id }, include: { user: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.contact.findMany({
      where: { workspaceId: workspace.id },
      select: { id: true, name: true, phone: true },
      orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } },
      take: 1000,
    }),
  ]);
  return (
    <Appointments
      me={user.id}
      appointments={JSON.parse(JSON.stringify(appointments))}
      members={members.map((m) => m.user)}
      contacts={contacts}
      settings={{ on: workspace.apptRemindersOn, offsets: parseOffsets(workspace.apptReminderOffsets), updates: workspace.apptUpdatesOn }}
      timezone={workspace.timezone}
    />
  );
}
