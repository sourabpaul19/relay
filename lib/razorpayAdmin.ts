// Checks and mode switching for the admin console's Billing settings.
import { prisma } from "./db";
import { checkKeys } from "./razorpay";
import { chargedPaise, rupees, type Plan } from "./plans";
import { loadPlans, onSale } from "./planStore";
import { razorpayPlanFor } from "./razorpayPlans";
import { hasKeys, missingParts, saveSetting, type RzConfig, type RzMode, type RzSettings } from "./razorpaySettings";

export type CheckResult = { problems: string[]; notes: string[] };

/** Proves the keys work, then makes sure every plan on sale exists in Razorpay at today's price. */
export async function checkConfig(c: RzConfig): Promise<CheckResult> {
  const missing = missingParts(c);
  const problems = missing.length ? [`Still missing: ${missing.join(", ")}.`] : [];
  if (!hasKeys(c)) return { problems, notes: [] };
  try {
    await checkKeys(c);
  } catch (e) {
    return { problems: [...problems, `Razorpay didn't accept these keys: ${(e as Error).message}`], notes: [] };
  }
  const plans = onSale(await loadPlans());
  if (!plans.length) problems.push("No plan is on sale. Add one under Plans.");
  const notes: string[] = [];
  for (const p of plans) {
    try {
      await razorpayPlanFor(c, p);
      notes.push(`${p.name}: customers pay ${rupees(chargedPaise(p))} a month${p.gst ? ", GST included" : ""}.`);
    } catch (e) {
      problems.push(`${p.name}: ${(e as Error).message}`);
    }
  }
  return { problems, notes };
}

/** After a plan is saved: creates it in Razorpay for each mode that has keys. Returns what went wrong, if anything. */
export async function syncPlan(s: RzSettings, plan: Plan): Promise<string[]> {
  const failed = await Promise.all(
    [s.test, s.live].filter(hasKeys).map((c) => razorpayPlanFor(c, plan).then(() => null, (e) => `${c.mode} mode: ${(e as Error).message}`))
  );
  return failed.filter((f) => f !== null);
}

/** Records which keys older subscriptions were made with, before the settings they depend on change. */
export async function stampOlderSubscriptions(s: RzSettings) {
  await prisma.account.updateMany({
    where: { razorpaySubscriptionId: { not: null }, razorpayMode: null },
    data: { razorpayMode: s.envMode ?? s.active },
  });
}

/** Test subscriptions give access without real money, so going live ends them. */
export async function switchMode(mode: RzMode) {
  if (mode === "test") {
    await saveSetting("razorpay.mode", mode);
    return 0;
  }
  const onTest = { razorpayMode: "test", razorpaySubscriptionId: { not: null } };
  const [, ended] = await prisma.$transaction([
    // A suspended account stays suspended.
    prisma.account.updateMany({ where: { ...onTest, status: { not: "suspended" } }, data: { status: "cancelled" } }),
    prisma.account.updateMany({
      where: onTest,
      data: { currentPeriodEnd: new Date(), cancelAtPeriodEnd: false, pendingPlan: null, razorpaySubscriptionId: null, razorpayMode: null, razorpayPlanId: null },
    }),
    saveSetting("razorpay.mode", mode),
  ]);
  return ended.count;
}
