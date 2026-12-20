import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";

const ci = (q: string) => ({ contains: q, mode: "insensitive" as const });

// Global search behind the Ctrl+K palette: contacts, message text, templates, broadcasts, follow-ups.
export const GET = handler(async (req) => {
  const { workspace } = await requireApi();
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 100);
  if (q.length < 2) return { contacts: [], messages: [], templates: [], broadcasts: [], tasks: [] };
  const digits = q.replace(/[\s+()-]/g, "");
  const isPhone = /^\d{3,}$/.test(digits);
  const ws = workspace.id;

  const [contacts, messages, templates, broadcasts, tasks] = await Promise.all([
    prisma.contact.findMany({
      where: {
        workspaceId: ws,
        OR: [{ name: ci(q) }, { email: ci(q) }, { company: ci(q) }, ...(isPhone ? [{ phone: { contains: digits } }] : [])],
      },
      orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } },
      take: 6,
      select: { id: true, name: true, phone: true, company: true, email: true },
    }),
    prisma.message.findMany({
      where: { workspaceId: ws, body: ci(q) },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, body: true, direction: true, kind: true, createdAt: true, contact: { select: { id: true, name: true, phone: true } } },
    }),
    prisma.template.findMany({
      where: { workspaceId: ws, OR: [{ name: ci(q) }, { body: ci(q) }] },
      take: 4,
      select: { id: true, name: true, body: true, status: true },
    }),
    prisma.broadcast.findMany({
      where: { workspaceId: ws, name: ci(q) },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, name: true, status: true, total: true },
    }),
    prisma.task.findMany({
      where: { workspaceId: ws, title: ci(q) },
      orderBy: { dueAt: "asc" },
      take: 4,
      select: { id: true, title: true, dueAt: true, done: true, contact: { select: { id: true, name: true, phone: true } } },
    }),
  ]);
  return { contacts, messages, templates, broadcasts, tasks };
});
