import type { Metadata } from "next";
import Tasks from "@/components/Tasks";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "Follow-ups" };

export default async function TasksPage() {
  const { workspace, user } = await requirePage();
  const include = {
    contact: { select: { id: true, name: true, phone: true } },
    assignee: { select: { name: true } },
  } as const;
  const [open, done, members, contacts] = await Promise.all([
    prisma.task.findMany({ where: { workspaceId: workspace.id, done: false }, orderBy: { dueAt: "asc" }, include, take: 500 }),
    // By when it was ticked off, so an old follow-up doesn't vanish the moment it's done.
    prisma.task.findMany({
      where: { workspaceId: workspace.id, done: true, doneAt: { gte: new Date(Date.now() - 7 * 86400000) } },
      orderBy: { doneAt: "desc" },
      include,
      take: 200,
    }),
    prisma.membership.findMany({ where: { workspaceId: workspace.id }, include: { user: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.contact.findMany({
      where: { workspaceId: workspace.id },
      select: { id: true, name: true, phone: true },
      orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } },
      take: 1000,
    }),
  ]);
  const tasks = [...open, ...done];
  return (
    <Tasks
      me={user.id}
      members={members.map((m) => m.user)}
      contacts={contacts}
      tasks={tasks.map((t) => ({
        id: t.id,
        title: t.title,
        dueAt: t.dueAt.toISOString(),
        done: t.done,
        contactId: t.contact.id,
        contactName: t.contact.name || "+" + t.contact.phone,
        assignee: t.assignee?.name ?? null,
        assigneeId: t.assigneeId,
      }))}
    />
  );
}
