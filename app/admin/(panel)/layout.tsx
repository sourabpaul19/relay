import AdminSidebar from "@/components/admin/AdminSidebar";
import { Toaster } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";

// The platform admin console: its own sidebar and pages, separate from any customer workspace.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireAdminPage();
  const now = new Date();
  // Accounts needing a look: failed payments, and trials ending within 3 days.
  const attention = await prisma.account.count({
    where: {
      OR: [
        { status: "past_due" },
        { status: "trialing", trialEndsAt: { gte: now, lte: new Date(now.getTime() + 3 * 86400_000) } },
      ],
    },
  });
  return (
    <div className="app adm-app">
      <AdminSidebar name={user.name} email={user.email} attention={attention} />
      <main className="main">{children}</main>
      <Toaster />
    </div>
  );
}
