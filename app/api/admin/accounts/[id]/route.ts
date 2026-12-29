// Platform admin: change a customer account (plan, status, trial, paid days, name) or delete it.
import { ENDED } from "@/lib/billing";
import { fetchSubscription } from "@/lib/razorpay";
import { accountMode, loadRazorpay } from "@/lib/razorpaySettings";
import { handler, readBody, str } from "@/lib/api";
import { prisma } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { requireSuperAdmin } from "@/lib/auth";
import { TRIAL } from "@/lib/plans";
import { loadPlans, onSale } from "@/lib/planStore";
import { audit } from "@/lib/audit";
import { adminLog } from "@/lib/admin";
import { APP_NAME } from "@/lib/brand";

const STATUSES = ["trialing", "active", "past_due", "cancelled", "suspended"];
const DAY = 86400_000;

function days(v: unknown, max: number) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `Days must be a whole number from 1 to ${max}.`);
  return n;
}

export const PATCH = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const account = await prisma.account.findUnique({ where: { id } });
  if (!account) throw new HttpError(404, "Account not found.");
  const b = await readBody(req);
  const reason = str(b.reason, 300);
  const data: { name?: string; plan?: string; status?: string; trialEndsAt?: Date; currentPeriodEnd?: Date; razorpaySubscriptionId?: null; razorpayMode?: null; razorpayPlanId?: null; cancelAtPeriodEnd?: false } = {};
  const done: { action: string; detail: string }[] = [];

  if ("name" in b) {
    const name = str(b.name, 120);
    if (!name) throw new HttpError(400, "Enter a name.");
    if (name !== account.name) {
      data.name = name;
      done.push({ action: "admin.account_renamed", detail: `${account.name} → ${name}` });
    }
  }
  const plans = await loadPlans();
  if ("plan" in b) {
    const plan = str(b.plan);
    if (!plans.some((p) => p.id === plan)) throw new HttpError(400, "Unknown plan.");
    if (plan !== account.plan) {
      data.plan = plan;
      done.push({ action: "admin.account_plan", detail: `${account.plan} → ${plan}` });
    }
  }
  if ("status" in b) {
    const status = str(b.status);
    if (!STATUSES.includes(status)) throw new HttpError(400, "Unknown status.");
    if (status === "suspended" && !reason) throw new HttpError(400, "Give a reason for suspending the account.");
    if (status !== account.status) {
      data.status = status;
      const action =
        status === "suspended" ? "admin.account_suspended" : account.status === "suspended" ? "admin.account_reactivated" : "admin.account_status";
      done.push({ action, detail: `${account.status} → ${status}` });
    }
  }
  if ("extendTrialDays" in b) {
    const n = days(b.extendTrialDays, 365);
    const from = Math.max(Date.now(), account.trialEndsAt?.getTime() ?? 0);
    data.trialEndsAt = new Date(from + n * DAY);
    data.status = "trialing";
    data.plan = "trial";
    done.push({ action: "admin.account_trial", detail: `+${n} days, ends ${data.trialEndsAt.toISOString().slice(0, 10)}` });
  }
  if ("grantDays" in b) {
    // Manual paid access (e.g. bank transfer): active from today, or from the current paid end if later.
    const n = days(b.grantDays, 400);
    const from = Math.max(Date.now(), account.status === "active" ? account.currentPeriodEnd?.getTime() ?? 0 : 0);
    data.status = "active";
    data.currentPeriodEnd = new Date(from + n * DAY);
    if (account.razorpayMode === "test") {
      // Real access from here on, so it no longer hangs on a test subscription.
      data.razorpaySubscriptionId = null;
      data.razorpayMode = null;
      data.razorpayPlanId = null;
    }
    // Paid days on the trial plan make no sense: use the first plan on sale if none was chosen.
    if ((data.plan ?? account.plan) === TRIAL) {
      const first = onSale(plans)[0];
      if (!first) throw new HttpError(400, "Choose a paid plan. None is on sale right now.");
      data.plan = first.id;
    }
    done.push({ action: "admin.account_grant", detail: `+${n} days, paid until ${data.currentPeriodEnd.toISOString().slice(0, 10)}` });
  }
  if (!done.length) return { ok: true, changed: false };

  // Reopening a cancelled account: let go of a subscription that has ended, or a repeated "cancelled" event
  // from Razorpay would close it again. One that still runs (cancelled here by mistake) stays linked.
  if (account.status === "cancelled" && data.status && data.status !== "cancelled" && account.razorpaySubscriptionId) {
    const settings = await loadRazorpay();
    const sub = await fetchSubscription(settings[accountMode(settings, account)], account.razorpaySubscriptionId).catch(() => null);
    if (sub && ENDED.includes(sub.status)) {
      data.razorpaySubscriptionId = null;
      data.razorpayMode = null;
      data.razorpayPlanId = null;
      data.cancelAtPeriodEnd = false;
    }
  }

  await prisma.account.update({ where: { id }, data });
  for (const d of done) {
    const detail = reason ? `${d.detail} · ${reason}` : d.detail;
    await adminLog(s.user, { action: d.action, targetType: "account", targetId: id, targetLabel: data.name ?? account.name, detail }, req);
    await audit({ accountId: id, user: { id: s.user.id, name: `${APP_NAME} support` }, action: d.action, detail, req });
  }
  return { ok: true, changed: true };
});

export const DELETE = handler(async (req, { id }) => {
  const s = await requireSuperAdmin();
  const account = await prisma.account.findUnique({
    where: { id },
    include: { workspaces: { select: { id: true } }, owner: { select: { email: true } } },
  });
  if (!account) throw new HttpError(404, "Account not found.");
  const b = await readBody(req);
  if (str(b.confirm, 200) !== account.name) throw new HttpError(400, "Type the account name exactly to confirm.");
  if (account.razorpaySubscriptionId && account.razorpayMode !== "test" && account.status !== "cancelled") {
    throw new HttpError(409, "This account still has a live Razorpay subscription. Cancel it in Razorpay (or set the status to cancelled) first.");
  }

  // People whose only access is through this account go with it; anyone else keeps their login.
  const wsIds = account.workspaces.map((w) => w.id);
  const members = await prisma.user.findMany({
    where: { memberships: { some: { workspaceId: { in: wsIds } } }, isSuperAdmin: false },
    select: {
      id: true,
      memberships: { select: { workspaceId: true } },
      _count: { select: { ownedAccounts: true } },
    },
  });
  const orphans = members.filter(
    (u) => u.memberships.every((m) => wsIds.includes(m.workspaceId)) && u._count.ownedAccounts <= (u.id === account.ownerId ? 1 : 0)
  );

  await prisma.account.delete({ where: { id } });
  let removedUsers = 0;
  for (const u of orphans) {
    try {
      await prisma.user.delete({ where: { id: u.id } });
      removedUsers++;
    } catch (e) {
      console.error("could not delete user", u.id, e);
    }
  }
  await adminLog(
    s.user,
    {
      action: "admin.account_deleted",
      targetType: "account",
      targetId: id,
      targetLabel: account.name,
      detail: `owner ${account.owner.email}, ${wsIds.length} workspace(s), ${removedUsers} login(s) removed`,
    },
    req
  );
  return { ok: true, removedUsers };
});
