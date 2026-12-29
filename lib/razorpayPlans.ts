// Keeps Razorpay's plans in step with ours, so nobody has to copy plan IDs by hand.
// A Razorpay plan's price can't be changed, so every price gets its own Razorpay plan. Subscribers stay
// on the one they signed up with; only new subscriptions use the new price.
import { prisma } from "./db";
import { createPlan, fetchPlan, isNotFound } from "./razorpay";
import { chargedPaise, type Plan } from "./plans";
import type { RzConfig } from "./razorpaySettings";

const matches = (r: { period: string; interval: number; item: { amount: number; currency: string } }, amount: number) =>
  r.period === "monthly" && r.interval === 1 && r.item.currency === "INR" && r.item.amount === amount;

/**
 * The Razorpay plan that charges exactly what this plan costs now, created if there isn't one yet.
 * Two first-time calls at once can create two identical plans, which is harmless: either one works.
 */
export async function razorpayPlanFor(c: RzConfig, plan: Plan): Promise<string> {
  const amount = chargedPaise(plan);
  const saved = await prisma.razorpayPlan.findMany({ where: { mode: c.mode, planId: plan.id, amount }, orderBy: { createdAt: "desc" } });
  const mine = saved.find((r) => r.keyId === c.keyId);
  if (mine) return mine.id;
  // Made with an earlier key. It still works if the key was only renewed, not swapped for another Razorpay account.
  for (const r of saved) {
    try {
      if (!matches(await fetchPlan(c, r.id), amount)) continue;
    } catch (e) {
      if (isNotFound(e)) continue;
      throw e;
    }
    await prisma.razorpayPlan.update({ where: { id: r.id }, data: { keyId: c.keyId } });
    return r.id;
  }
  const made = await createPlan(c, { name: plan.name, amount, description: plan.tagline, notes: { plan: plan.id } });
  if (!matches(made, amount)) throw new Error(`Razorpay created ${made.id} with a different price than asked for.`);
  await prisma.razorpayPlan.create({ data: { id: made.id, mode: c.mode, keyId: c.keyId, planId: plan.id, price: plan.price, amount } });
  return made.id;
}

/** The plan and price behind a Razorpay plan ID, for any price it has ever had. */
export const planOfRazorpay = (id: string | null | undefined) =>
  id ? prisma.razorpayPlan.findUnique({ where: { id }, select: { planId: true, price: true, amount: true } }) : null;

/** What each subscription pays, by Razorpay plan ID: the price when it was taken out, not today's. */
export async function paidPrices(): Promise<Record<string, number>> {
  const rows = await prisma.razorpayPlan.findMany({ select: { id: true, price: true } });
  return Object.fromEntries(rows.map((r) => [r.id, r.price]));
}
