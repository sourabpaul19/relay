// Subscription plans. Prices are in INR per month. Edit freely: limits are enforced server-side.
// WhatsApp conversation fees are billed by Meta directly to each business's WhatsApp account.

export type PlanId = "trial" | "starter" | "growth" | "agency";

export type Plan = {
  id: PlanId;
  name: string;
  price: number; // INR / month
  tagline: string;
  limits: {
    workspaces: number;
    seats: number; // distinct team members across all workspaces
    contacts: number; // across all workspaces
    broadcastsPerMonth: number; // broadcast messages per calendar month
  };
  whiteLabel: boolean;
  highlights: string[];
};

export const TRIAL_DAYS = 14;

export const PLANS: Record<PlanId, Plan> = {
  trial: {
    id: "trial",
    name: "Free trial",
    price: 0,
    tagline: `${TRIAL_DAYS} days, no card needed`,
    limits: { workspaces: 1, seats: 3, contacts: 1000, broadcastsPerMonth: 500 },
    whiteLabel: false,
    highlights: [],
  },
  starter: {
    id: "starter",
    name: "Starter",
    price: 999,
    tagline: "For a single small business",
    limits: { workspaces: 1, seats: 3, contacts: 2500, broadcastsPerMonth: 5000 },
    whiteLabel: false,
    highlights: ["1 WhatsApp number", "3 team members", "2,500 contacts", "5,000 broadcast messages / month", "Shared inbox, pipeline, automations"],
  },
  growth: {
    id: "growth",
    name: "Growth",
    price: 2499,
    tagline: "For growing teams",
    limits: { workspaces: 3, seats: 10, contacts: 15000, broadcastsPerMonth: 30000 },
    whiteLabel: false,
    highlights: ["3 WhatsApp numbers", "10 team members", "15,000 contacts", "30,000 broadcast messages / month", "Analytics dashboard", "Scheduled broadcasts"],
  },
  agency: {
    id: "agency",
    name: "Agency",
    price: 6999,
    tagline: "Manage many client accounts",
    limits: { workspaces: 25, seats: 60, contacts: 150000, broadcastsPerMonth: 250000 },
    whiteLabel: true,
    highlights: ["25 client workspaces", "60 team members", "150,000 contacts", "250,000 broadcast messages / month", "White-label branding", "Priority support"],
  },
};

export const PAID_PLANS: PlanId[] = ["starter", "growth", "agency"];

export const getPlan = (id: string): Plan => PLANS[(id as PlanId)] ?? PLANS.trial;

/** Razorpay plan id configured for a paid plan (create plans in the Razorpay dashboard). */
export function razorpayPlanId(plan: PlanId) {
  const map: Record<string, string | undefined> = {
    starter: process.env.RAZORPAY_PLAN_STARTER,
    growth: process.env.RAZORPAY_PLAN_GROWTH,
    agency: process.env.RAZORPAY_PLAN_AGENCY,
  };
  return map[plan] || null;
}

export function planFromRazorpayId(rzPlanId: string): PlanId | null {
  for (const p of PAID_PLANS) if (razorpayPlanId(p) === rzPlanId) return p;
  return null;
}

export type AccountLike = {
  plan: string;
  status: string;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
};

export const GRACE_DAYS = 5;

/** Whether the account may send messages and create things. Inbound messages are always recorded. */
export function accountAccess(a: AccountLike, now = new Date()): { active: boolean; reason?: string } {
  const t = now.getTime();
  switch (a.status) {
    case "suspended":
      return { active: false, reason: "This account is suspended. Please contact support." };
    case "trialing":
      if (a.trialEndsAt && a.trialEndsAt.getTime() > t) return { active: true };
      return { active: false, reason: "Your free trial has ended. Choose a plan to keep sending messages." };
    case "active": {
      // Razorpay renewals move currentPeriodEnd forward; manual grants expire on their own.
      const end = a.currentPeriodEnd?.getTime();
      if (!end || t < end + GRACE_DAYS * 86400000) return { active: true };
      return { active: false, reason: "Your plan has expired. Choose a plan to keep sending messages." };
    }
    case "past_due": {
      const end = a.currentPeriodEnd?.getTime() ?? 0;
      if (t < end + GRACE_DAYS * 86400000) return { active: true };
      return { active: false, reason: "Your last payment failed. Update your payment to keep sending messages." };
    }
    case "cancelled":
      if (a.currentPeriodEnd && a.currentPeriodEnd.getTime() > t) return { active: true };
      return { active: false, reason: "Your subscription has ended. Choose a plan to keep sending messages." };
    default:
      return { active: false, reason: "Choose a plan to continue." };
  }
}

export function daysLeft(d: Date | null, now = new Date()) {
  if (!d) return 0;
  return Math.max(0, Math.ceil((d.getTime() - now.getTime()) / 86400000));
}
