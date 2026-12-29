// Subscription lifecycle, shared by Checkout verification and Razorpay webhooks.
import { prisma } from "./db";
import { audit } from "./audit";
import { TRIAL } from "./plans";
import { planOfRazorpay } from "./razorpayPlans";
import { accountMode, hasKeys, hasRealAccess, loadRazorpay, type RzMode, type RzSettings } from "./razorpaySettings";
import { cancelSubscription, fetchSubscription, type RzSubscription } from "./razorpay";

type RzPayment = { id: string; amount: number; currency: string; status: string };

const DAY = 86400_000;
/** Razorpay will never charge a subscription in one of these states again. */
export const ENDED = ["cancelled", "completed", "expired"];

/** Which of our plans a subscription is for: its Razorpay plan says so, or the note we put on it. */
async function planOfSubscription(sub: RzSubscription, fallback: string) {
  const id = (await planOfRazorpay(sub.plan_id))?.planId ?? sub.notes?.plan;
  if (id && id !== TRIAL && (await prisma.plan.findUnique({ where: { id }, select: { id: true } }))) return id;
  return fallback;
}

export async function activateSubscription(accountId: string, sub: RzSubscription, mode: RzMode, payment?: RzPayment | null) {
  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account) return;
  const settings = await loadRazorpay();
  if (mode === "test" && hasRealAccess(settings, account)) {
    console.warn(`Ignored test subscription ${sub.id}: account ${accountId} has real paid access`);
    return;
  }
  const paidPlan = await planOfSubscription(sub, account.pendingPlan ?? account.plan);
  const previous = account.razorpaySubscriptionId;
  const renewal = previous === sub.id;
  // A renewal at the same price keeps the plan an admin may have moved the account to.
  const plan = renewal && account.razorpayPlanId === sub.plan_id && account.plan !== TRIAL ? account.plan : paidPlan;

  const before = renewal ? account.currentPeriodEnd?.getTime() ?? 0 : 0;
  // Razorpay may not have set the period yet. Never leave it empty: that would mean access for ever.
  const end = sub.current_end ? sub.current_end * 1000 : before || Date.now() + 31 * DAY;
  const status = account.status === "suspended" ? "suspended" : "active"; // paying doesn't lift a suspension

  await prisma.$transaction([
    prisma.account.update({
      where: { id: accountId },
      data: {
        plan,
        status,
        razorpaySubscriptionId: sub.id,
        razorpayMode: mode,
        razorpayPlanId: sub.plan_id,
        currentPeriodEnd: new Date(Math.max(end, before)), // events can arrive out of order
        // A requested cancellation stands until Razorpay actually bills another period.
        cancelAtPeriodEnd: renewal && end <= before ? account.cancelAtPeriodEnd : false,
        pendingPlan: null,
      },
    }),
    ...(previous && !renewal
      ? [
          prisma.replacedSubscription.upsert({
            where: { id: previous },
            create: { id: previous, accountId, mode: accountMode(settings, account) },
            update: {},
          }),
        ]
      : []),
  ]);

  // Plan change = new subscription; stop billing the old one right away.
  if (previous && !renewal) await stopBilling(settings, previous, accountMode(settings, account));

  if (payment) await recordPayment(accountId, payment, mode, paidPlan);
  if (!renewal || account.status !== status) {
    await audit({ accountId, action: "billing.activated", detail: `${plan} (${sub.id})${mode === "test" ? " · test mode" : ""}` });
  }
}

/** Cancels a replaced subscription now. If Razorpay can't be reached, the scheduler tries again. */
async function stopBilling(settings: RzSettings, id: string, mode: RzMode) {
  await prisma.replacedSubscription.updateMany({ where: { id }, data: { triedAt: new Date() } });
  try {
    if (!hasKeys(settings[mode])) throw new Error(`no ${mode} keys`);
    try {
      await cancelSubscription(settings[mode], id, false);
    } catch (e) {
      // It may have ended on its own already.
      if (!ENDED.includes((await fetchSubscription(settings[mode], id)).status)) throw e;
    }
    await prisma.replacedSubscription.updateMany({ where: { id }, data: { cancelledAt: new Date() } });
  } catch (e) {
    console.error(`Could not cancel replaced subscription ${id}; will try again`, e);
  }
}

/** Run by the scheduler, so a customer is never billed for two plans because one cancel call failed. */
export async function retryCancellations() {
  const left = await prisma.replacedSubscription.findMany({
    where: { cancelledAt: null, triedAt: { lt: new Date(Date.now() - 30 * 60_000) } },
    orderBy: { triedAt: "asc" },
    take: 10,
  });
  if (!left.length) return;
  const settings = await loadRazorpay();
  for (const r of left) await stopBilling(settings, r.id, r.mode as RzMode);
}

export async function recordPayment(accountId: string, p: RzPayment, mode: RzMode, plan?: string) {
  await prisma.payment.upsert({
    where: { razorpayPaymentId: p.id },
    create: { accountId, razorpayPaymentId: p.id, amount: p.amount, currency: p.currency, status: p.status, plan, mode },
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

export async function handleRazorpayEvent(evt: RzEvent, mode: RzMode) {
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

  const periodEnd = account.currentPeriodEnd?.getTime() ?? 0;
  const subEnd = (sub.current_end ?? 0) * 1000;

  switch (evt.event) {
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed": {
      const replaced = await prisma.replacedSubscription.findUnique({ where: { id: sub.id } });
      const late = isCurrent && account.status === "cancelled" && subEnd <= periodEnd; // it ended after this event
      let now = sub;
      if (!isCurrent && !replaced) {
        // A new subscription, perhaps paid in another tab. Ask Razorpay how it stands today, in case this event is old.
        const config = (await loadRazorpay())[mode];
        if (hasKeys(config)) now = await fetchSubscription(config, sub.id);
      }
      if (replaced || late || ENDED.includes(now.status)) {
        if (payment) await recordPayment(account.id, payment, mode, await planOfSubscription(sub, account.plan));
        if (replaced && !replaced.cancelledAt) await stopBilling(await loadRazorpay(), sub.id, mode);
      } else {
        await activateSubscription(account.id, now, mode, payment);
      }
      break;
    }
    case "subscription.pending":
    case "subscription.halted":
    case "subscription.paused":
      // Not if it was paid since (an older period), and never over a suspension or a cancellation.
      if (isCurrent && account.status === "active" && !(subEnd && subEnd < periodEnd)) {
        await prisma.account.update({ where: { id: account.id }, data: { status: "past_due" } });
        await audit({ accountId: account.id, action: "billing.past_due", detail: evt.event });
      }
      break;
    case "subscription.cancelled":
    case "subscription.completed":
      if (isCurrent && account.status !== "cancelled") {
        await prisma.account.update({
          where: { id: account.id },
          // A suspended account stays suspended, but no longer has a subscription that bills it.
          data: { ...(account.status === "suspended" ? { razorpaySubscriptionId: null, razorpayPlanId: null } : { status: "cancelled" }), cancelAtPeriodEnd: false },
        });
        await audit({ accountId: account.id, action: "billing.cancelled", detail: sub.id });
      }
      break;
  }
}
