import Link from "next/link";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PAGE_SIZE, pageOf } from "@/lib/admin";
import { ago, fmtDate } from "@/lib/adminFormat";
import { Filters } from "@/components/admin/ui";
import Pager, { LinkTabs } from "@/components/admin/Pager";
import { MemberActions } from "@/components/admin/AccountDetail";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Users · Admin" };
const DAY = 86400_000;

export default async function Users({ searchParams }: { searchParams: Promise<{ q?: string; state?: string; page?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const params = { q: sp.q?.trim().slice(0, 100) || undefined, state: sp.state || undefined };
  const page = pageOf(sp.page);
  const week = new Date(Date.now() - 7 * DAY);
  const q = params.q ?? "";
  const base: Prisma.UserWhereInput = {
    isSuperAdmin: false,
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const states: Record<string, Prisma.UserWhereInput> = {
    active: { lastLoginAt: { gte: week } },
    never: { lastLoginAt: null },
    disabled: { disabledAt: { not: null } },
    owners: { ownedAccounts: { some: {} } },
  };
  const where: Prisma.UserWhereInput = { AND: [base, states[params.state ?? ""] ?? {}] };
  const [total, users, counts] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ lastLoginAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, name: true, email: true, createdAt: true, lastLoginAt: true, disabledAt: true, emailVerifiedAt: true,
        ownedAccounts: { select: { id: true } },
        memberships: { select: { role: true, workspace: { select: { name: true, account: { select: { id: true, name: true } } } } } },
      },
    }),
    Promise.all([
      prisma.user.count({ where: base }),
      ...["active", "owners", "never", "disabled"].map((k) => prisma.user.count({ where: { AND: [base, states[k]] } })),
    ]),
  ]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="muted">Every customer login across all accounts. Platform admins are on the Admin team page.</p>
        </div>
        <span className="spacer" />
        <a className="btn" href="/api/admin/reports/export?type=users">{Icon.download} Export CSV</a>
      </div>
      <LinkTabs
        base="/admin/users"
        params={params}
        name="state"
        tabs={[
          { value: "", label: "All", count: counts[0] },
          { value: "active", label: "Active this week", count: counts[1] },
          { value: "owners", label: "Account owners", count: counts[2] },
          { value: "never", label: "Never signed in", count: counts[3] },
          { value: "disabled", label: "Login off", count: counts[4] },
        ]}
      />
      <Filters search="Search name or email" />
      <div className="table-wrap">
        <table className="table adm-table">
          <thead>
            <tr><th>Person</th><th>Accounts and roles</th><th>Last signed in</th><th>Joined</th><th>Login</th><th /></tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const accs = new Map<string, { name: string; roles: Set<string> }>();
              for (const m of u.memberships) {
                const e = accs.get(m.workspace.account.id) ?? { name: m.workspace.account.name, roles: new Set<string>() };
                e.roles.add(m.role);
                accs.set(m.workspace.account.id, e);
              }
              return (
                <tr key={u.id}>
                  <td><b>{u.name}</b><div className="faint small">{u.email}</div></td>
                  <td>
                    {[...accs.entries()].map(([id, e]) => (
                      <div key={id} className="small">
                        <Link href={`/admin/accounts/${id}`}>{e.name}</Link> <span className="faint" style={{ textTransform: "capitalize" }}>· {[...e.roles].join(", ")}</span>
                      </div>
                    ))}
                    {!accs.size && <span className="faint small">No workspace</span>}
                  </td>
                  <td>{u.lastLoginAt ? ago(u.lastLoginAt) : <span className="faint">never</span>}</td>
                  <td>{fmtDate(u.createdAt)}</td>
                  <td>{u.disabledAt ? <span className="badge red">Off</span> : <span className="badge green">On</span>}{!u.emailVerifiedAt && <> <span className="badge">Email not confirmed</span></>}</td>
                  <td className="r"><MemberActions user={{ id: u.id, name: u.name, email: u.email, disabled: !!u.disabledAt, verified: !!u.emailVerifiedAt }} /></td>
                </tr>
              );
            })}
            {!users.length && <tr><td colSpan={6} className="empty">No users match.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager base="/admin/users" params={params} page={page} size={PAGE_SIZE} total={total} />
    </div>
  );
}
