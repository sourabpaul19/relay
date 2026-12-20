import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireAccountOwner } from "@/lib/auth";
import { cancelSubscription } from "@/lib/razorpay";
import { audit } from "@/lib/audit";

// Cancels at the end of the current billing period; access continues until then.
export const POST = handler(async (req) => {
  const { account, user } = await requireAccountOwner();
  if (!account.razorpaySubscriptionId || account.status !== "active") {
    throw new HttpError(400, "There's no active subscription to cancel.");
  }
  await cancelSubscription(account.razorpaySubscriptionId, true);
  await prisma.account.update({ where: { id: account.id }, data: { cancelAtPeriodEnd: true } });
  await audit({ accountId: account.id, user, action: "billing.cancel_requested", req });
  return { ok: true };
});
