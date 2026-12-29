import { handler, readBody } from "@/lib/api";
import { adminLog } from "@/lib/admin";
import { requireSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { chargedPaise, rupees } from "@/lib/plans";
import { getPlan, parsePlan, planSlug } from "@/lib/planStore";
import { syncPlan } from "@/lib/razorpayAdmin";
import { loadRazorpay } from "@/lib/razorpaySettings";

// Creates a plan here and, if it's on sale, in Razorpay.
export const POST = handler(async (req) => {
  const s = await requireSuperAdmin();
  const data = parsePlan(await readBody(req));
  const all = await prisma.plan.findMany({ select: { id: true, name: true, sort: true } });
  if (all.some((p) => p.name.toLowerCase() === data.name.toLowerCase())) throw new HttpError(400, "Another plan already has this name.");
  const id = planSlug(data.name, all.map((p) => p.id));
  await prisma.$transaction([
    ...(data.popular ? [prisma.plan.updateMany({ data: { popular: false } })] : []),
    prisma.plan.create({ data: { id, ...data, sort: Math.max(0, ...all.map((p) => p.sort)) + 1 } }),
  ]);
  const plan = await getPlan(id);
  await adminLog(s.user, { action: "admin.plan_created", targetType: "system", targetLabel: plan.name, detail: `${rupees(chargedPaise(plan))} a month${plan.gst ? " incl. GST" : ""}` }, req);
  const problems = plan.active ? await syncPlan(await loadRazorpay(), plan) : [];
  return { message: "Plan created.", problems };
});
