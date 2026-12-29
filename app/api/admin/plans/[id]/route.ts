import { handler, readBody } from "@/lib/api";
import { adminLog } from "@/lib/admin";
import { requireSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { chargedPaise, rupees, TRIAL } from "@/lib/plans";
import { getPlan, loadPlans, parsePlan } from "@/lib/planStore";
import { syncPlan } from "@/lib/razorpayAdmin";
import { loadRazorpay } from "@/lib/razorpaySettings";

// Saves a plan, or moves it one place up or down with { move }.
export const PATCH = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const plans = await loadPlans();
  const before = plans.find((p) => p.id === id);
  if (!before) throw new HttpError(404, "This plan no longer exists.");
  const b = await readBody(req);

  if (b.move === "up" || b.move === "down") {
    const order = plans.filter((p) => p.id !== TRIAL).map((p) => p.id);
    const from = order.indexOf(id);
    const to = from + (b.move === "up" ? -1 : 1);
    if (from < 0 || to < 0 || to >= order.length) throw new HttpError(400, "This plan can't move further.");
    [order[from], order[to]] = [order[to], order[from]];
    await prisma.$transaction(order.map((p, i) => prisma.plan.update({ where: { id: p }, data: { sort: i + 1 } })));
    return { message: "Order saved." };
  }

  const data = parsePlan(b, id === TRIAL);
  if (plans.some((p) => p.id !== id && p.name.toLowerCase() === data.name.toLowerCase())) throw new HttpError(400, "Another plan already has this name.");
  await prisma.$transaction([
    ...(data.popular ? [prisma.plan.updateMany({ where: { id: { not: id } }, data: { popular: false } })] : []),
    prisma.plan.update({ where: { id }, data }),
  ]);
  const plan = await getPlan(id);
  const changes = [
    before.name !== plan.name && `renamed from ${before.name}`,
    chargedPaise(before) !== chargedPaise(plan) && `charge ${rupees(chargedPaise(before))} → ${rupees(chargedPaise(plan))}`,
    JSON.stringify(before.limits) !== JSON.stringify(plan.limits) && "limits",
    before.whiteLabel !== plan.whiteLabel && "white-label",
    before.active !== plan.active && (plan.active ? "put on sale" : "hidden"),
  ].filter(Boolean);
  await adminLog(s.user, { action: "admin.plan_edited", targetType: "system", targetLabel: plan.name, detail: changes.join(", ") || "text only" }, req);
  const problems = id !== TRIAL && plan.active ? await syncPlan(await loadRazorpay(), plan) : [];
  return { message: "Plan saved.", problems };
});

// Only a plan nobody has used. Anything else is hidden instead, so accounts and payments keep their plan.
export const DELETE = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  if (id === TRIAL) throw new HttpError(400, "New accounts start on the trial, so it can't be deleted.");
  const plan = await prisma.plan.findUnique({ where: { id } });
  if (!plan) throw new HttpError(404, "This plan no longer exists.");
  await prisma.$transaction(
    async (tx) => {
      const accounts = await tx.account.count({ where: { OR: [{ plan: id }, { pendingPlan: id }] } });
      const payments = await tx.payment.count({ where: { plan: id } });
      if (accounts || payments) throw new HttpError(400, "Accounts or payments use this plan, so it can't be deleted. Take it off sale instead.");
      await tx.plan.delete({ where: { id } });
    },
    { isolationLevel: "Serializable" }
  );
  await adminLog(s.user, { action: "admin.plan_deleted", targetType: "system", targetLabel: plan.name }, req);
  return { message: "Plan deleted." };
});
