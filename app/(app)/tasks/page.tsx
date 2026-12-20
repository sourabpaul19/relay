import type { Metadata } from "next";
import Tasks from "@/components/Tasks";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "Follow-ups" };

export default async function TasksPage() {
  const { workspace, user } = await requirePage();
  const tasks = await prisma.task.findMany({
    where: {
      workspaceId: workspace.id,
      OR: [{ done: false }, { done: true, createdAt: { gte: new Date(Date.now() - 7 * 86400000) } }],
    },
    orderBy: [{ done: "asc" }, { dueAt: "asc" }],
    include: {
      contact: { select: { id: true, name: true, phone: true } },
      assignee: { select: { name: true } },
    },
    take: 500,
  });
  return (
    <Tasks
      me={user.id}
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
