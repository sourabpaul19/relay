// Platform reports for the product owner (super admin): revenue, growth, plans and per-account usage
// across every customer account. Aggregates only: no message text or contact details leave this module.
import { prisma } from "./db";
import { TRIAL_DAYS, type Plan } from "./plans";
import { loadPlans, planIn } from "./planStore";
import { paidPrices } from "./razorpayPlans";

const DAY = 86400_000;
export const REPORT_TZ = "Asia/Kolkata";
export const MONTH_PRESETS = [3, 6, 12] as const;

/** "YYYY-MM" of a date in the report time zone. */
export function monthKey(d: Date, tz = REPORT_TZ) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}`;
}

/** The last `n` month keys, oldest first, ending with the month of `now`. */
export function monthList(now: Date, n: number, tz = REPORT_TZ) {
  const [y, m] = monthKey(now, tz).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const t = y * 12 + (m - 1) - (n - 1 - i);
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
  });
}

/** Start of the month `key` in the report time zone (IST has no DST, so a fixed offset is exact). */
export function monthStart(key: string, tz = REPORT_TZ) {
  const base = Date.parse(`${key}-01T00:00:00Z`);
  // Offset of tz at that instant, in ms (positive east of UTC).
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(base));
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const local = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return new Date(base - (local - base));
}

export type RawAccount = {
  id: string;
  name: string;
  plan: string;
  status: string;
  createdAt: Date;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  ownerName: string;
  ownerEmail: string;
  ownerLastLogin: Date | null;
  workspaceIds: string[];
  connectedWorkspaces: number;
  seats: number;
  /** On a test-mode subscription, which brings in no money. */
  test?: boolean;
  /** What the subscription pays a month, if that isn't today's plan price. */
  pays?: number;
};
export type RawPayment = { accountId: string; amount: number; createdAt: Date; razorpayPaymentId: string; plan: string | null };
export type RawInput = {
  plans: Plan[];
  accounts: RawAccount[];
  payments: RawPayment[]; // captured payments, all time
  messages: { workspaceId: string; direction: string; n: number }[]; // within the period, notes excluded
  lastMessageAt: Record<string, Date>; // per workspace, all time
  contacts: Record<string, number>; // per workspace
  broadcastsThisMonth: Record<string, number>; // per workspace
};

export const PAYING = new Set(["active", "past_due"]);
const isPaying = (a: RawAccount) => PAYING.has(a.status) && !a.test;
const monthlyPrice = (a: RawAccount, plans: Plan[]) => a.pays ?? planIn(plans, a.plan).price;
const RISK_DAYS = 14;
const NEAR_LIMIT = 0.8;
const TRIAL_SOON_DAYS = 3;

export type Flag = "at_risk" | "near_limit" | "trial_ending" | "payment_failed" | "never_used";
export type AccountUsage = {
  id: string;
  name: string;
  owner: string;
  email: string;
  plan: string;
  status: string;
  mrr: number;
  createdAt: string;
  workspaces: number;
  connected: number;
  seats: number;
  seatsLimit: number;
  contacts: number;
  contactsLimit: number;
  broadcastsMonth: number;
  broadcastsLimit: number;
  messagesIn: number;
  messagesOut: number;
  lastActive: string | null;
  revenue: number; // lifetime, rupees
  flags: Flag[];
};

export function computePlatformReport(raw: RawInput, now: Date, months: number) {
  const keys = monthList(now, months);
  const periodStart = monthStart(keys[0]);
  const t = now.getTime();

  // Workspace -> account.
  const wsAccount = new Map<string, string>();
  for (const a of raw.accounts) for (const w of a.workspaceIds) wsAccount.set(w, a.id);

  const msgIn = new Map<string, number>();
  const msgOut = new Map<string, number>();
  let totalIn = 0;
  let totalOut = 0;
  for (const m of raw.messages) {
    const acc = wsAccount.get(m.workspaceId);
    if (!acc) continue;
    const map = m.direction === "in" ? msgIn : msgOut;
    map.set(acc, (map.get(acc) ?? 0) + m.n);
    if (m.direction === "in") totalIn += m.n;
    else totalOut += m.n;
  }

  // Payments: lifetime per account, first payment, revenue per month.
  const lifetime = new Map<string, number>();
  const firstPaid = new Map<string, Date>();
  const revenueByMonth = new Map<string, number>();
  for (const p of raw.payments) {
    lifetime.set(p.accountId, (lifetime.get(p.accountId) ?? 0) + p.amount);
    const f = firstPaid.get(p.accountId);
    if (!f || p.createdAt < f) firstPaid.set(p.accountId, p.createdAt);
    const k = monthKey(p.createdAt);
    revenueByMonth.set(k, (revenueByMonth.get(k) ?? 0) + p.amount);
  }

  // Monthly growth.
  const signupsByMonth = new Map<string, number>();
  for (const a of raw.accounts) {
    const k = monthKey(a.createdAt);
    signupsByMonth.set(k, (signupsByMonth.get(k) ?? 0) + 1);
  }
  const newPayingByMonth = new Map<string, number>();
  for (const d of firstPaid.values()) {
    const k = monthKey(d);
    newPayingByMonth.set(k, (newPayingByMonth.get(k) ?? 0) + 1);
  }
  const monthly = keys.map((k) => ({
    month: k,
    signups: signupsByMonth.get(k) ?? 0,
    newPaying: newPayingByMonth.get(k) ?? 0,
    revenue: (revenueByMonth.get(k) ?? 0) / 100,
  }));

  // Plans.
  const planRows = raw.plans.map((p) => {
    const of = raw.accounts.filter((a) => a.plan === p.id);
    const payers = of.filter(isPaying);
    const paying = payers.length;
    return {
      plan: p.id,
      name: p.name,
      price: p.price,
      accounts: of.length,
      paying,
      trialing: of.filter((a) => a.status === "trialing").length,
      cancelled: of.filter((a) => a.status === "cancelled").length,
      suspended: of.filter((a) => a.status === "suspended").length,
      mrr: payers.reduce((s, a) => s + monthlyPrice(a, raw.plans), 0),
    };
  });

  // Per-account usage and flags.
  const accounts: AccountUsage[] = raw.accounts.map((a) => {
    const plan = planIn(raw.plans, a.plan);
    const contacts = a.workspaceIds.reduce((s, w) => s + (raw.contacts[w] ?? 0), 0);
    const broadcastsMonth = a.workspaceIds.reduce((s, w) => s + (raw.broadcastsThisMonth[w] ?? 0), 0);
    const lastMsg = a.workspaceIds.reduce<Date | null>((m, w) => {
      const d = raw.lastMessageAt[w];
      return d && (!m || d > m) ? d : m;
    }, null);
    // Last active = latest of the owner's sign-in and the newest message in any workspace.
    const last = lastMsg && (!a.ownerLastLogin || lastMsg > a.ownerLastLogin) ? lastMsg : a.ownerLastLogin;
    const paying = isPaying(a);
    const flags: Flag[] = [];
    if (a.status === "past_due") flags.push("payment_failed");
    if (paying && (!lastMsg || t - lastMsg.getTime() > RISK_DAYS * DAY)) flags.push("at_risk");
    const ratios = [
      a.seats / plan.limits.seats,
      contacts / plan.limits.contacts,
      broadcastsMonth / plan.limits.broadcastsPerMonth,
      // One-number plans always use 1 of 1 workspace; that's not a reason to upgrade.
      plan.limits.workspaces > 1 ? a.workspaceIds.length / plan.limits.workspaces : 0,
    ];
    if (a.status !== "suspended" && ratios.some((r) => r >= NEAR_LIMIT)) flags.push("near_limit");
    const trialEnd = a.trialEndsAt?.getTime() ?? a.createdAt.getTime() + TRIAL_DAYS * DAY;
    if (a.status === "trialing" && trialEnd > t && trialEnd - t <= TRIAL_SOON_DAYS * DAY) flags.push("trial_ending");
    if (!lastMsg && a.connectedWorkspaces === 0 && t - a.createdAt.getTime() > 3 * DAY) flags.push("never_used");
    return {
      id: a.id,
      name: a.name,
      owner: a.ownerName,
      email: a.ownerEmail,
      plan: a.plan,
      status: a.status,
      mrr: paying ? monthlyPrice(a, raw.plans) : 0,
      createdAt: a.createdAt.toISOString(),
      workspaces: a.workspaceIds.length,
      connected: a.connectedWorkspaces,
      seats: a.seats,
      seatsLimit: plan.limits.seats,
      contacts,
      contactsLimit: plan.limits.contacts,
      broadcastsMonth,
      broadcastsLimit: plan.limits.broadcastsPerMonth,
      messagesIn: msgIn.get(a.id) ?? 0,
      messagesOut: msgOut.get(a.id) ?? 0,
      lastActive: last ? last.toISOString() : null,
      revenue: (lifetime.get(a.id) ?? 0) / 100,
      flags,
    };
  });
  accounts.sort((x, y) => y.messagesIn + y.messagesOut - (x.messagesIn + x.messagesOut) || y.mrr - x.mrr);

  // Headline numbers.
  const payingAccounts = raw.accounts.filter(isPaying);
  const mrr = planRows.reduce((s, p) => s + p.mrr, 0);
  // Trial conversion: accounts that signed up in the period and whose trial is over; share that ever paid.
  const cohort = raw.accounts.filter((a) => {
    if (a.createdAt < periodStart) return false;
    const end = a.trialEndsAt?.getTime() ?? a.createdAt.getTime() + TRIAL_DAYS * DAY;
    return end <= t || firstPaid.has(a.id);
  });
  const converted = cohort.filter((a) => firstPaid.has(a.id)).length;
  const active7 = accounts.filter((a) => a.lastActive && t - Date.parse(a.lastActive) <= 7 * DAY).length;

  return {
    months: keys,
    periodStart: periodStart.toISOString(),
    totals: {
      accounts: raw.accounts.length,
      mrr,
      arr: mrr * 12,
      paying: payingAccounts.length,
      arpa: payingAccounts.length ? Math.round(mrr / payingAccounts.length) : 0,
      trialing: raw.accounts.filter((a) => a.status === "trialing").length,
      revenue: monthly.reduce((s, m) => s + m.revenue, 0),
      signups: monthly.reduce((s, m) => s + m.signups, 0),
      conversion: cohort.length ? converted / cohort.length : null,
      conversionOf: cohort.length,
      active7,
      messagesIn: totalIn,
      messagesOut: totalOut,
      workspaces: raw.accounts.reduce((s, a) => s + a.workspaceIds.length, 0),
      connected: raw.accounts.reduce((s, a) => s + a.connectedWorkspaces, 0),
    },
    monthly,
    plans: planRows,
    accounts,
    flagCounts: (["at_risk", "near_limit", "trial_ending", "payment_failed", "never_used"] as Flag[]).reduce(
      (o, f) => ({ ...o, [f]: accounts.filter((a) => a.flags.includes(f)).length }),
      {} as Record<Flag, number>
    ),
  };
}

export type PlatformReport = ReturnType<typeof computePlatformReport>;

export function parseMonths(v: string | null | undefined) {
  const n = Number(v);
  return (MONTH_PRESETS as readonly number[]).includes(n) ? n : 12;
}

/** Loads everything the report needs from the database. */
export async function loadPlatformInput(now: Date, months: number): Promise<RawInput> {
  const periodStart = monthStart(monthList(now, months)[0]);
  const thisMonth = monthStart(monthKey(now));
  const [accounts, payments, messages, lastMsgs, contacts, broadcasts, memberships, plans, prices] = await Promise.all([
    prisma.account.findMany({
      select: {
        id: true, name: true, plan: true, status: true, createdAt: true, trialEndsAt: true, currentPeriodEnd: true, razorpayMode: true, razorpayPlanId: true,
        owner: { select: { name: true, email: true, lastLoginAt: true } },
        workspaces: { select: { id: true, waPhoneNumberId: true } },
      },
    }),
    prisma.payment.findMany({
      where: { status: "captured", mode: "live" },
      select: { accountId: true, amount: true, createdAt: true, razorpayPaymentId: true, plan: true },
    }),
    prisma.message.groupBy({
      by: ["workspaceId", "direction"],
      where: { createdAt: { gte: periodStart }, kind: { not: "note" } },
      _count: { _all: true },
    }),
    prisma.message.groupBy({ by: ["workspaceId"], where: { kind: { not: "note" } }, _max: { createdAt: true } }),
    prisma.contact.groupBy({ by: ["workspaceId"], _count: { _all: true } }),
    prisma.message.groupBy({
      by: ["workspaceId"],
      where: { broadcastId: { not: null }, createdAt: { gte: thisMonth } },
      _count: { _all: true },
    }),
    prisma.membership.findMany({ select: { userId: true, workspace: { select: { accountId: true } } } }),
    loadPlans(),
    paidPrices(),
  ]);

  const seats = new Map<string, Set<string>>();
  for (const m of memberships) {
    const s = seats.get(m.workspace.accountId) ?? new Set<string>();
    s.add(m.userId);
    seats.set(m.workspace.accountId, s);
  }
  const rec = <T,>(rows: { workspaceId: string }[], val: (r: never) => T) =>
    Object.fromEntries(rows.map((r) => [r.workspaceId, val(r as never)])) as Record<string, T>;

  return {
    plans,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      plan: a.plan,
      status: a.status,
      createdAt: a.createdAt,
      trialEndsAt: a.trialEndsAt,
      currentPeriodEnd: a.currentPeriodEnd,
      ownerName: a.owner.name,
      ownerEmail: a.owner.email,
      ownerLastLogin: a.owner.lastLoginAt,
      workspaceIds: a.workspaces.map((w) => w.id),
      connectedWorkspaces: a.workspaces.filter((w) => w.waPhoneNumberId).length,
      seats: seats.get(a.id)?.size ?? 0,
      test: a.razorpayMode === "test",
      pays: prices[a.razorpayPlanId ?? ""],
    })),
    payments,
    messages: messages.map((m) => ({ workspaceId: m.workspaceId, direction: m.direction, n: m._count._all })),
    lastMessageAt: rec(lastMsgs.filter((m) => m._max.createdAt), (r: { _max: { createdAt: Date } }) => r._max.createdAt),
    contacts: rec(contacts, (r: { _count: { _all: number } }) => r._count._all),
    broadcastsThisMonth: rec(broadcasts, (r: { _count: { _all: number } }) => r._count._all),
  };
}

export async function buildPlatformReport(months: number, now = new Date()) {
  return computePlatformReport(await loadPlatformInput(now, months), now, months);
}
