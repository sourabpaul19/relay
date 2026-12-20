// Called by the browser after Razorpay Checkout succeeds. The webhook is the source of truth,
// but verifying here activates the plan instantly.
import { handler, readBody, str } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { fetchSubscription, verifyCheckoutSignature } from "@/lib/razorpay";
import { activateSubscription } from "@/lib/billing";

export const POST = handler(async (req) => {
  const { account } = await requireAccountOwner();
  const b = await readBody(req);
  const paymentId = str(b.razorpay_payment_id, 100);
  const subscriptionId = str(b.razorpay_subscription_id, 100);
  if (!verifyCheckoutSignature(paymentId, subscriptionId, str(b.razorpay_signature, 200))) {
    throw new HttpError(400, "Payment verification failed.");
  }
  const sub = await fetchSubscription(subscriptionId);
  if (sub.notes?.accountId !== account.id) throw new HttpError(400, "Subscription does not belong to this account.");
  await activateSubscription(account.id, sub);
  return { ok: true };
});
