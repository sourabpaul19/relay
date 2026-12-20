import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ago, fmtDate } from "@/lib/adminFormat";
import { AddAdmin, AdminRowActions, MyAccount } from "@/components/admin/Team";

export const metadata = { title: "Admin team · Admin" };

export default async function Team() {
  const { user } = await requireAdminPage();
  const admins = await prisma.user.findMany({
    where: { isSuperAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true, createdAt: true, lastLoginAt: true },
  });
  const lastIn = await prisma.adminEvent.groupBy({
    by: ["adminId"],
    where: { action: "admin.signed_in", adminId: { in: admins.map((a) => a.id) } },
    _max: { createdAt: true },
  });
  const pending = (a: (typeof admins)[number]) => !a.lastLoginAt;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Admin team</h1>
          <p className="muted">People who can open this console. Admin logins are separate from customer logins and can&apos;t open the customer app.</p>
        </div>
        <span className="spacer" />
        <AddAdmin />
      </div>
      <div className="table-wrap" style={{ marginBottom: 24 }}>
        <table className="table adm-table">
          <thead><tr><th>Admin</th><th>Status</th><th>Last signed in</th><th>Added</th><th /></tr></thead>
          <tbody>
            {admins.map((a) => {
              const last = lastIn.find((l) => l.adminId === a.id)?._max.createdAt ?? a.lastLoginAt;
              return (
                <tr key={a.id}>
                  <td><b>{a.name}</b>{a.id === user.id && <span className="badge violet" style={{ marginLeft: 6 }}>you</span>}<div className="faint small">{a.email}</div></td>
                  <td>{pending(a) ? <span className="badge amber">Invited, not signed in yet</span> : <span className="badge green">Active</span>}</td>
                  <td>{last ? ago(last) : <span className="faint">never</span>}</td>
                  <td>{fmtDate(a.createdAt)}</td>
                  <td className="r">{a.id !== user.id && <AdminRowActions admin={{ id: a.id, name: a.name, email: a.email }} canRemove={admins.length > 1} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <MyAccount email={user.email} />
    </div>
  );
}
