import type { Metadata } from "next";
import Contacts from "@/components/Contacts";
import { isAdmin, requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseTags } from "@/lib/util";
import { workspaceTags } from "@/lib/tags";
import { contactOrder, contactWhere, readFilters } from "@/lib/contactFilters";

export const metadata: Metadata = { title: "Contacts" };

const PAGE_SIZE = 50;

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspace, membership } = await requirePage();
  const sp = await searchParams;
  const filters = readFilters(sp);
  const page = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1);
  const where = contactWhere(workspace.id, filters);

  const [contacts, matching, total, optedOut, stages, members, tags] = await Promise.all([
    prisma.contact.findMany({
      where,
      orderBy: contactOrder(filters.sort),
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { stage: { select: { name: true, color: true } }, assignee: { select: { name: true } } },
    }),
    prisma.contact.count({ where }),
    prisma.contact.count({ where: { workspaceId: workspace.id } }),
    prisma.contact.count({ where: { workspaceId: workspace.id, optedOut: true } }),
    prisma.stage.findMany({ where: { workspaceId: workspace.id }, orderBy: { position: "asc" }, select: { id: true, name: true, color: true } }),
    prisma.membership.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "asc" },
      select: { user: { select: { id: true, name: true } } },
    }),
    workspaceTags(workspace.id),
  ]);

  const panel = sp.panel === "add" || sp.panel === "import" ? sp.panel : "";
  return (
    <Contacts
      canAdmin={isAdmin(membership.role)}
      filters={filters}
      page={page}
      pageSize={PAGE_SIZE}
      matching={matching}
      total={total}
      optedOut={optedOut}
      stages={stages}
      members={members.map((m) => m.user)}
      tags={tags}
      initialPanel={panel}
      contacts={contacts.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email,
        company: c.company,
        tags: parseTags(c.tags),
        stage: c.stage,
        assignee: c.assignee?.name ?? null,
        optedOut: c.optedOut,
        status: c.status,
        dealValue: c.dealValue,
        lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
      }))}
    />
  );
}
