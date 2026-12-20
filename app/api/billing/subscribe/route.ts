import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { usage } from "@/lib/limits";
import { PAID_PLANS, PLANS, razorpayPlanId, type PlanId } from "@/lib/plans";
import { billingConfigured, createSubscription, publicKeyId } from "@/lib/razorpay";
import { APP_NAME } from "@/lib/brand";

// Creates a Razorpay subscription; the browser then opens Razorpay Checkout with its id.
export const POST = handler(async (req) => {
  const { account, user } = await requireAccountOwner();
  if (!billingConfigured()) {
    throw new HttpError(503, "Online payments aren't set up yet. Please contact support to upgrade.");
  }
  const plan = str((await readBody(req)).plan) as PlanId;
  if (!PAID_PLANS.includes(plan)) throw new HttpError(400, "Choose a plan.");
  if (plan === account.plan && account.status === "active" && !account.cancelAtPeriodEnd) {
    throw new HttpError(400, "You're already on this plan.");
  }
  const rzPlan = razorpayPlanId(plan);
  if (!rzPlan) throw new HttpError(503, `The ${PLANS[plan].name} plan isn't configured for payments yet.`);

  // Downgrades must fit the new plan's limits.
  const u = await usage(account.id);
  const lim = PLANS[plan].limits;
  for (const [k, label] of [["workspaces", "workspaces"], ["seats", "team members"], ["contacts", "contacts"]] as const) {
    if (u[k] > lim[k]) {
      throw new HttpError(
        400,
        `You have ${u[k].toLocaleString()} ${label}, but ${PLANS[plan].name} allows ${lim[k].toLocaleString()}. Remove some first, or pick a bigger plan.`
      );
    }
  }

  const sub = await createSubscription(rzPlan, { accountId: account.id, plan });
  await prisma.account.update({ where: { id: account.id }, data: { pendingPlan: plan } });
  return {
    keyId: publicKeyId(),
    subscriptionId: sub.id,
    name: APP_NAME,
    description: `${PLANS[plan].name} plan: ₹${PLANS[plan].price.toLocaleString("en-IN")}/month`,
    prefill: { name: user.name, email: user.email },
  };
});
