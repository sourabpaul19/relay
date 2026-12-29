// What a subscription plan is, plus the rules for account access. Safe to import in the browser.
// The plans themselves live in the database and are edited in the admin console (see lib/planStore.ts).
// WhatsApp conversation fees are billed by Meta directly to each business's WhatsApp account.

export type PlanLimits = {
  workspaces: number;
  seats: number; // distinct team members across all workspaces
  contacts: number; // across all workspaces
  broadcastsPerMonth: number; // broadcast messages per calendar month
};

export type Plan = {
  id: string;
  name: string;
  price: number; // INR / month
  /** Razorpay charges the price plus GST. Off: the price is all the customer pays. */
  gst: boolean;
  tagline: string;
  limits: PlanLimits;
  whiteLabel: boolean;
  extras: string[]; // lines on the plan card after the limits
  popular: boolean;
  active: boolean; // on sale
};

export const TRIAL_DAYS = 14;
/** The plan new accounts start on. It can be edited but never sold, hidden or deleted. */
export const TRIAL = "trial";
export const GST_PERCENT = 18;

/** What the customer pays each month, in paise. */
export const chargedPaise = (p: Pick<Plan, "price" | "gst">) => p.price * (p.gst ? 100 + GST_PERCENT : 100);

export const rupees = (paise: number) =>
  "₹" + (paise / 100).toLocaleString("en-IN", paise % 100 ? { minimumFractionDigits: 2 } : undefined);

/** The lines on a plan card. Limits are written from the real numbers, so the card can't promise something else. */
export function planFeatures(p: Pick<Plan, "limits" | "whiteLabel" | "extras">) {
  const n = (v: number, one: string, many: string) => `${v.toLocaleString("en-IN")} ${v === 1 ? one : many}`;
  return [
    p.whiteLabel ? n(p.limits.workspaces, "client workspace", "client workspaces") : n(p.limits.workspaces, "WhatsApp number", "WhatsApp numbers"),
    n(p.limits.seats, "team member", "team members"),
    n(p.limits.contacts, "contact", "contacts"),
    n(p.limits.broadcastsPerMonth, "broadcast message / month", "broadcast messages / month"),
    ...(p.whiteLabel ? ["White-label branding"] : []),
    ...p.extras,
  ];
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
