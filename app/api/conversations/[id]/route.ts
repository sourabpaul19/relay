import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { windowOpen } from "@/lib/messaging";
import { parseTags } from "@/lib/util";
import { APPT_INCLUDE } from "@/lib/appointmentInput";
import { parseOffsets } from "@/lib/appointments";

export const GET = handler(async (_req, { id }) => {
  const { workspace } = await requireApi();
  const contact = await prisma.contact.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!contact) throw new HttpError(404, "Conversation not found.");

  const [messages, tasks, appointments] = await Promise.all([
    prisma.message.findMany({
      where: { contactId: id },
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        sender: { select: { name: true } },
        automation: { select: { name: true } },
        broadcast: { select: { name: true } },
        media: { select: { id: true, kind: true, mimeType: true, fileName: true, size: true } },
        replyTo: {
          select: {
            id: true,
            body: true,
            direction: true,
            kind: true,
            sender: { select: { name: true } },
            media: { select: { id: true, kind: true, fileName: true } },
          },
        },
      },
    }),
    prisma.task.findMany({
      where: { contactId: id },
      orderBy: [{ done: "asc" }, { dueAt: "asc" }],
      include: { assignee: { select: { name: true } } },
    }),
    prisma.appointment.findMany({ where: { contactId: id }, orderBy: { startsAt: "asc" }, take: 50, include: APPT_INCLUDE }),
  ]);
  // History since the oldest message shown (or everything, for a short chat).
  const oldest = messages.length === 300 ? messages[messages.length - 1]!.createdAt : new Date(0);
  const [activities, stats] = await Promise.all([
    prisma.activity.findMany({
      where: { contactId: id, createdAt: { gte: oldest } },
      orderBy: { createdAt: "asc" },
      take: 500,
      select: { id: true, type: true, detail: true, actor: true, createdAt: true },
    }),
    prisma.message.groupBy({ by: ["direction", "kind"], where: { contactId: id }, _count: true, _min: { createdAt: true } }),
  ]);
  const count = (f: (s: (typeof stats)[number]) => boolean) => stats.filter(f).reduce((n, s) => n + s._count, 0);
  const firstMessageAt = stats.reduce<Date | null>((d, s) => (s._min.createdAt && (!d || s._min.createdAt < d) ? s._min.createdAt : d), null);
  if (contact.unread) await prisma.contact.update({ where: { id }, data: { unread: 0 } });

  return {
    contact: { ...contact, unread: 0, tags: parseTags(contact.tags), windowOpen: windowOpen(contact) },
    messages: messages.reverse(),
    tasks,
    appointments,
    appointmentSettings: { on: workspace.apptRemindersOn, offsets: parseOffsets(workspace.apptReminderOffsets) },
    activities,
    history: {
      received: count((s) => s.direction === "in"),
      sent: count((s) => s.direction === "out" && s.kind !== "note"),
      notes: count((s) => s.kind === "note"),
      firstMessageAt,
      tasksDone: tasks.filter((t) => t.done).length,
    },
  };
});
