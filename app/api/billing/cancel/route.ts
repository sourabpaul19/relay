import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { ENDED } from "@/lib/billing";
import { cancelSubscription, fetchSubscription } from "@/lib/razorpay";
import { audit } from "@/lib/audit";
import { accountMode, hasKeys, loadRazorpay } from "@/lib/razorpaySettings";

// Cancels at the end of the current billing period; access continues until then.
// After a failed payment there is no paid period left to run, so it stops at once.
export const POST = handler(async (req) => {
  const { account, user } = await requireAccountOwner();
  // A suspended account can cancel too: Razorpay would keep charging it otherwise.
  const id = account.razorpaySubscriptionId;
  if (!id || !["active", "past_due", "suspended"].includes(account.status)) {
    throw new HttpError(400, "There's no active subscription to cancel.");
  }
  if (account.cancelAtPeriodEnd) throw new HttpError(400, "This subscription is already set to end.");
  const settings = await loadRazorpay();
  const config = settings[accountMode(settings, account)];
  if (!hasKeys(config)) throw new HttpError(503, "We can't reach your subscription right now. Please contact support to cancel it.");
  let atEnd = account.status !== "past_due";
  try {
    await cancelSubscription(config, id, atEnd);
  } catch (e) {
    // Already ended at Razorpay, but we never heard: just catch up.
    const sub = await fetchSubscription(config, id).catch(() => null);
    if (!sub || !ENDED.includes(sub.status)) {
      console.error(`Razorpay refused to cancel ${id}`, e);
      throw new HttpError(502, "Razorpay couldn't cancel the subscription just now. Please try again, or contact support.");
    }
    atEnd = false;
  }
  await prisma.account.update({
    where: { id: account.id },
    data: atEnd ? { cancelAtPeriodEnd: true } : { ...(account.status === "suspended" ? { razorpaySubscriptionId: null, razorpayPlanId: null } : { status: "cancelled" }), cancelAtPeriodEnd: false },
  });
  await audit({ accountId: account.id, user, action: "billing.cancel_requested", req });
  return { ok: true, message: atEnd ? "Your subscription will end at the close of this billing period." : "Your subscription is cancelled. You won't be charged again." };
});
