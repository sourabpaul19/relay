import Link from "next/link";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { actionLabel, PAGE_SIZE, pageOf } from "@/lib/admin";
import { fmtDateTime } from "@/lib/adminFormat";
import { Filters } from "@/components/admin/ui";
import Pager, { LinkTabs } from "@/components/admin/Pager";

export const metadata = { title: "Activity log · Admin" };

export default async function Activity({ searchParams }: { searchParams: Promise<{ q?: string; log?: string; page?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const params = { q: sp.q?.trim().slice(0, 100) || undefined, log: sp.log === "customers" ? "customers" : undefined };
  const page = pageOf(sp.page);
  const q = params.q ?? "";
  const ci = { contains: q, mode: "insensitive" as const };

  let table: React.ReactNode;
  let total: number;
  if (params.log === "customers") {
    const where: Prisma.AuditLogWhereInput = q ? { OR: [{ action: ci }, { userName: ci }, { detail: ci }, { account: { name: ci } }] } : {};
    const [n, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { account: { select: { id: true, name: true } } } }),
    ]);
    total = n;
    table = (
      <table className="table adm-table">
        <thead><tr><th>When</th><th>Account</th><th>Who</th><th>What</th><th>Details</th><th>IP address</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="nowrap">{fmtDateTime(r.createdAt)}</td>
              <td><Link href={`/admin/accounts/${r.account.id}`}>{r.account.name}</Link></td>
              <td>{r.userName ?? "System"}</td>
              <td>{actionLabel(r.action)}</td>
              <td className="faint small adm-detail-cell" title={r.detail}>{r.detail}</td>
              <td className="faint small">{r.ip ?? "–"}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={6} className="empty">Nothing recorded.</td></tr>}
        </tbody>
      </table>
    );
  } else {
    const where: Prisma.AdminEventWhereInput = q ? { OR: [{ action: ci }, { adminName: ci }, { targetLabel: ci }, { detail: ci }] } : {};
    const [n, rows] = await Promise.all([
      prisma.adminEvent.count({ where }),
      prisma.adminEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    ]);
    total = n;
    table = (
      <table className="table adm-table">
        <thead><tr><th>When</th><th>Admin</th><th>What</th><th>On</th><th>Details</th><th>IP address</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="nowrap">{fmtDateTime(r.createdAt)}</td>
              <td><b>{r.adminName}</b></td>
              <td>{actionLabel(r.action)}</td>
              <td>
                {r.targetType === "account" && r.targetId && r.action !== "admin.account_deleted" ? (
                  <Link href={`/admin/accounts/${r.targetId}`}>{r.targetLabel}</Link>
                ) : (
                  r.targetLabel || "–"
                )}
                {r.targetType && <div className="faint small">{r.targetType}</div>}
              </td>
              <td className="faint small adm-detail-cell" title={r.detail}>{r.detail}</td>
              <td className="faint small">{r.ip ?? "–"}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={6} className="empty">Nothing recorded yet.</td></tr>}
        </tbody>
      </table>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Activity log</h1>
          <p className="muted">A permanent record of what platform admins did, and of sign-ins and changes inside customer accounts.</p>
        </div>
      </div>
      <LinkTabs
        base="/admin/activity"
        params={params}
        name="log"
        tabs={[
          { value: "", label: "Admin actions" },
          { value: "customers", label: "Customer accounts" },
        ]}
      />
      <Filters search="Search action, person, account or details" />
      <div className="table-wrap">{table}</div>
      <Pager base="/admin/activity" params={params} page={page} size={PAGE_SIZE} total={total} />
    </div>
  );
}
