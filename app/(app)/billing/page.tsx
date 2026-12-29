import Billing from "@/components/Billing";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { usage } from "@/lib/limits";
import { accountAccess } from "@/lib/plans";
import { loadPlans, onSale, planIn } from "@/lib/planStore";
import { planOfRazorpay } from "@/lib/razorpayPlans";
import { checkoutFor, loadRazorpay } from "@/lib/razorpaySettings";

export const metadata = { title: "Billing" };

export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { user, account } = await requirePage();
  if (account.ownerId !== user.id) {
    return (
      <div className="page">
        <h1>Billing</h1>
        <p className="muted">Only the account owner can manage billing. Ask them to upgrade if you need more capacity.</p>
      </div>
    );
  }
  const [used, payments, razorpay, plans, paying] = await Promise.all([
    usage(account.id),
    prisma.payment.findMany({ where: { accountId: account.id }, orderBy: { createdAt: "desc" }, take: 24 }),
    loadRazorpay(),
    loadPlans(),
    planOfRazorpay(account.razorpayPlanId),
  ]);
  const access = accountAccess(account);
  const { plan: wanted } = await searchParams;
  return (
    <Billing
      account={{
        name: account.name,
        plan: account.plan,
        status: account.status,
        trialEndsAt: account.trialEndsAt?.toISOString() ?? null,
        currentPeriodEnd: account.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: account.cancelAtPeriodEnd,
        hasSubscription: !!account.razorpaySubscriptionId,
        paying: account.razorpaySubscriptionId ? paying?.amount ?? null : null,
        test: account.razorpayMode === "test",
        active: access.active,
        reason: access.reason ?? null,
        brandName: account.brandName ?? "",
        brandColor: account.brandColor ?? "",
      }}
      plans={onSale(plans)}
      current={planIn(plans, account.plan)}
      usage={used}
      payments={payments.map((p) => ({ id: p.id, ref: p.razorpayPaymentId, amount: p.amount, status: p.status, plan: p.plan && (plans.find((x) => x.id === p.plan)?.name ?? p.plan), at: p.createdAt.toISOString(), test: p.mode === "test" }))}
      checkout={checkoutFor(razorpay, user.email)}
      highlight={onSale(plans).some((p) => p.id === wanted) ? wanted! : null}
    />
  );
}
