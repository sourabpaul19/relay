// Subscription lifecycle, shared by Checkout verification and Razorpay webhooks.
import { prisma } from "./db";
import { audit } from "./audit";
import { planFromRazorpayId, type PlanId } from "./plans";
import { cancelSubscription, type RzSubscription } from "./razorpay";

type RzPayment = { id: string; amount: number; currency: string; status: string };

export async function activateSubscription(accountId: string, sub: RzSubscription, payment?: RzPayment | null) {
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account) return;
  const plan = (planFromRazorpayId(sub.plan_id) ?? (sub.notes?.plan as PlanId | undefined) ?? account.pendingPlan ?? account.plan) as string;
  const previous = account.razorpaySubscriptionId;

  await prisma.account.update({
    where: { id: accountId },
    data: {
      plan,
      status: "active",
      razorpaySubscriptionId: sub.id,
      currentPeriodEnd: sub.current_end ? new Date(sub.current_end * 1000) : account.currentPeriodEnd,
      cancelAtPeriodEnd: false,
      pendingPlan: null,
    },
  });

  // Plan change = new subscription; stop billing the old one right away.
  if (previous && previous !== sub.id) {
    cancelSubscription(previous, false).catch((e) => console.error("Cancel old subscription failed", e));
  }

  if (payment) await recordPayment(accountId, payment, plan);
  if (previous !== sub.id || account.status !== "active") {
    await audit({ accountId, action: "billing.activated", detail: `${plan} (${sub.id})` });
  }
}

export async function recordPayment(accountId: string, p: RzPayment, plan?: string) {
  await prisma.payment.upsert({
    where: { razorpayPaymentId: p.id },
    create: { accountId, razorpayPaymentId: p.id, amount: p.amount, currency: p.currency, status: p.status, plan },
    update: { status: p.status },
  });
}

type RzEvent = {
  event: string;
  payload: {
    subscription?: { entity: RzSubscription };
    payment?: { entity: RzPayment };
  };
};

export async function handleRazorpayEvent(evt: RzEvent) {
  const sub = evt.payload.subscription?.entity;
  if (!sub) return;
  const account =
    (sub.notes?.accountId && (await prisma.account.findUnique({ where: { id: sub.notes.accountId } }))) ||
    (await prisma.account.findUnique({ where: { razorpaySubscriptionId: sub.id } }));
  if (!account) {
    console.warn(`Razorpay event ${evt.event} for unknown subscription ${sub.id}`);
    return;
  }
  const isCurrent = account.razorpaySubscriptionId === sub.id;
  const payment = evt.payload.payment?.entity;

  switch (evt.event) {
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed":
      // Ignore late events from a subscription we already replaced.
      // Accept: the current subscription, a first subscription, or the new one from a plan change in progress.
      if (
        isCurrent ||
        !account.razorpaySubscriptionId ||
        (account.pendingPlan && sub.notes?.accountId === account.id && sub.notes?.plan === account.pendingPlan)
      ) {
        await activateSubscription(account.id, sub, payment);
      } else if (payment) {
        await recordPayment(account.id, payment);
      }
      break;
    case "subscription.pending":
    case "subscription.halted":
    case "subscription.paused":
      if (isCurrent) {
        await prisma.account.update({ where: { id: account.id }, data: { status: "past_due" } });
        await audit({ accountId: account.id, action: "billing.past_due", detail: evt.event });
      }
      break;
    case "subscription.cancelled":
    case "subscription.completed":
      if (isCurrent) {
        await prisma.account.update({
          where: { id: account.id },
          data: { status: "cancelled", cancelAtPeriodEnd: false },
        });
        await audit({ accountId: account.id, action: "billing.cancelled", detail: sub.id });
      }
      break;
  }
}
