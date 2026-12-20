// CSV export of the workspace's contacts. Accepts the Contacts page filters, so
// "Export" downloads exactly what is on screen (all contacts when no filter is set).
import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireApi } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { parseTags } from "@/lib/util";
import { contactOrder, contactWhere, readFilters } from "@/lib/contactFilters";

const cell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@]/.test(s)) s = "'" + s; // prevent formula injection in Excel
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const GET = handler(async (req) => {
  const { workspace, account, user } = await requireApi(["owner", "admin"]);
  const filters = readFilters(new URL(req.url).searchParams);
  const contacts = await prisma.contact.findMany({
    where: contactWhere(workspace.id, filters),
    orderBy: filters.sort ? contactOrder(filters.sort) : { createdAt: "asc" },
    include: { stage: { select: { name: true } }, assignee: { select: { name: true } } },
  });
  const rows = [
    ["phone", "name", "email", "company", "tags", "stage", "deal_value", "owner", "opted_out", "created_at", "last_message_at"],
    ...contacts.map((c) => [
      "+" + c.phone,
      c.name,
      c.email,
      c.company,
      parseTags(c.tags).join(";"),
      c.stage?.name ?? "",
      c.dealValue,
      c.assignee?.name ?? "",
      c.optedOut ? "yes" : "no",
      c.createdAt.toISOString(),
      c.lastMessageAt?.toISOString() ?? "",
    ]),
  ];
  await audit({ accountId: account.id, workspaceId: workspace.id, user, action: "contacts.exported", detail: `${contacts.length} contacts`, req });
  const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});
