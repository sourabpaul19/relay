import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { usage } from "@/lib/limits";
import { chargedPaise, rupees } from "@/lib/plans";
import { loadPlans, onSale } from "@/lib/planStore";
import { createSubscription, RazorpayError } from "@/lib/razorpay";
import { planOfRazorpay, razorpayPlanFor } from "@/lib/razorpayPlans";
import { checkoutFor, hasRealAccess, loadRazorpay } from "@/lib/razorpaySettings";
import { APP_NAME } from "@/lib/brand";

// Creates a Razorpay subscription; the browser then opens Razorpay Checkout with its id.
export const POST = handler(async (req) => {
  const { account, user } = await requireAccountOwner();
  // Paying doesn't lift a suspension, so don't take the money.
  if (account.status === "suspended") throw new HttpError(403, "This account is suspended. Please contact support.");
  const settings = await loadRazorpay();
  const mode = checkoutFor(settings, user.email);
  if (mode === "closed") {
    throw new HttpError(503, "Online payment isn't open yet. Please contact support to upgrade.");
  }
  if (mode === "test" && hasRealAccess(settings, account)) {
    throw new HttpError(409, "This account already has paid access, so a test payment can't replace it. Test with an account on a free trial.");
  }
  const config = settings[mode];
  const body = await readBody(req);
  const id = str(body.plan);
  const plan = onSale(await loadPlans()).find((p) => p.id === id);
  if (!plan) throw new HttpError(400, "That plan isn't on sale any more. Reload the page and choose another.");
  const amount = chargedPaise(plan);
  // The price can change while the page is open. Nobody should pay an amount they didn't see.
  if (body.amount !== amount) throw new HttpError(409, `The price is now ${rupees(amount)} a month. Reload the page to see the new prices.`);
  // Already paying for this plan at this price. (Access granted by an admin has no subscription, so it can start one.)
  if (id === account.plan && account.status === "active" && account.razorpaySubscriptionId && !account.cancelAtPeriodEnd) {
    const paying = await planOfRazorpay(account.razorpayPlanId);
    if (!paying || paying.amount === amount) throw new HttpError(400, "You're already on this plan.");
  }

  // Downgrades must fit the new plan's limits.
  const u = await usage(account.id);
  const lim = plan.limits;
  for (const [k, label] of [["workspaces", "workspaces"], ["seats", "team members"], ["contacts", "contacts"]] as const) {
    if (u[k] > lim[k]) {
      throw new HttpError(
        400,
        `You have ${u[k].toLocaleString()} ${label}, but ${plan.name} allows ${lim[k].toLocaleString()}. Remove some first, or pick a bigger plan.`
      );
    }
  }

  const sub = await razorpayPlanFor(config, plan)
    .then((rzPlan) => createSubscription(config, rzPlan, { accountId: account.id, plan: id }))
    .catch((e) => {
      if (!(e instanceof RazorpayError)) throw e;
      // Usually wrong keys, or subscriptions not enabled: the admin sees the reason under Billing settings.
      console.error(`Razorpay refused checkout for ${id} (${mode} mode): ${e.message}`);
      throw new HttpError(502, "We couldn't start the payment. You haven't been charged. Please try again, or contact support if it keeps happening.");
    });
  await prisma.account.update({ where: { id: account.id }, data: { pendingPlan: id } });
  return {
    keyId: config.keyId,
    subscriptionId: sub.id,
    name: APP_NAME,
    description: `${plan.name} plan: ${rupees(amount)}/month${plan.gst ? " incl. GST" : ""}`,
    prefill: { name: user.name, email: user.email },
  };
});
