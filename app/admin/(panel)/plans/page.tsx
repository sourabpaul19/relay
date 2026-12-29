import PlansAdmin from "@/components/admin/PlansAdmin";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { chargedPaise } from "@/lib/plans";
import { loadPlans } from "@/lib/planStore";
import { hasKeys, loadRazorpay } from "@/lib/razorpaySettings";

export const metadata = { title: "Plans · Admin" };

export default async function Page() {
  await requireAdminPage();
  const [plans, accounts, pending, payments, rz, settings] = await Promise.all([
    loadPlans(),
    prisma.account.groupBy({ by: ["plan"], _count: { _all: true } }),
    prisma.account.groupBy({ by: ["pendingPlan"], where: { pendingPlan: { not: null } }, _count: { _all: true } }),
    prisma.payment.groupBy({ by: ["plan"], _count: { _all: true } }),
    prisma.razorpayPlan.findMany({ select: { id: true, planId: true, mode: true, keyId: true, amount: true } }),
    loadRazorpay(),
  ]);
  const modes = [settings.test, settings.live].filter(hasKeys);
  return (
    <PlansAdmin
      hasKeys={modes.length > 0}
      plans={plans.map((p) => {
        const count = accounts.find((a) => a.plan === p.id)?._count._all ?? 0;
        return {
          ...p,
          accounts: count,
          used: count > 0 || pending.some((a) => a.pendingPlan === p.id) || payments.some((x) => x.plan === p.id),
          razorpay: modes.map((c) => ({
            mode: c.mode,
            id: rz.find((r) => r.planId === p.id && r.mode === c.mode && r.keyId === c.keyId && r.amount === chargedPaise(p))?.id ?? null,
          })),
        };
      })}
    />
  );
}
