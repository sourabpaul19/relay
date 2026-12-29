// Called by the browser after Razorpay Checkout succeeds. The webhook is the source of truth,
// but verifying here activates the plan instantly.
import { handler, readBody, str } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { fetchSubscription, verifyCheckoutSignature } from "@/lib/razorpay";
import { activateSubscription, ENDED } from "@/lib/billing";
import { prisma } from "@/lib/db";
import { checkoutFor, loadRazorpay } from "@/lib/razorpaySettings";

export const POST = handler(async (req) => {
  const { account, user } = await requireAccountOwner();
  const b = await readBody(req);
  const paymentId = str(b.razorpay_payment_id, 100);
  const subscriptionId = str(b.razorpay_subscription_id, 100);
  const settings = await loadRazorpay();
  const signature = str(b.razorpay_signature, 200);
  const mode = (["live", "test"] as const).find((m) => verifyCheckoutSignature(paymentId, subscriptionId, signature, settings[m].keySecret));
  if (!mode || (mode === "test" && checkoutFor(settings, user.email) !== "test")) {
    throw new HttpError(400, "Payment verification failed.");
  }
  const sub = await fetchSubscription(settings[mode], subscriptionId);
  if (sub.notes?.accountId !== account.id) throw new HttpError(400, "Subscription does not belong to this account.");
  // An old receipt sent again must not bring back a subscription that has ended.
  const replaced = await prisma.replacedSubscription.findUnique({ where: { id: sub.id } });
  if (replaced || [...ENDED, "halted"].includes(sub.status)) throw new HttpError(400, "This subscription has ended.");
  await activateSubscription(account.id, sub, mode);
  return { ok: true };
});
