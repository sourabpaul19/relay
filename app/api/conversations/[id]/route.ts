import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireApi } from "@/lib/auth";
import { windowOpen } from "@/lib/messaging";
import { MAX_ROWS, MESSAGE_PAGE, pageLimit } from "@/lib/paging";
import { parseTags } from "@/lib/util";
import { APPT_INCLUDE } from "@/lib/appointmentInput";
import { parseOffsets } from "@/lib/appointments";

// ?limit=<n>: how many messages to return, newest kept (300 unless "load older" asked for more).
export const GET = handler(async (req, { id }) => {
  const { workspace } = await requireApi();
  const limit = pageLimit(new URL(req.url).searchParams.get("limit"), MESSAGE_PAGE);
  const contact = await prisma.contact.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!contact) throw new HttpError(404, "Conversation not found.");

  const [found, tasks, appointments] = await Promise.all([
    prisma.message.findMany({
      where: { contactId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1, // one extra shows whether there are older ones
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
  const older = found.length > limit;
  const messages = found.slice(0, limit);
  // History since the oldest message shown (or everything, once the whole chat is loaded).
  const oldest = older ? messages[messages.length - 1]!.createdAt : new Date(0);
  const [activities, stats] = await Promise.all([
    prisma.activity.findMany({
      where: { contactId: id, createdAt: { gte: oldest } },
      orderBy: { createdAt: "desc" }, // if there are too many, leave out the oldest
      take: Math.max(500, limit),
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
    hasOlder: older && limit < MAX_ROWS,
    tasks,
    appointments,
    appointmentSettings: { on: workspace.apptRemindersOn, offsets: parseOffsets(workspace.apptReminderOffsets), updates: workspace.apptUpdatesOn },
    activities: activities.reverse(),
    history: {
      received: count((s) => s.direction === "in"),
      sent: count((s) => s.direction === "out" && s.kind !== "note"),
      notes: count((s) => s.kind === "note"),
      firstMessageAt,
      tasksDone: tasks.filter((t) => t.done).length,
    },
  };
});
