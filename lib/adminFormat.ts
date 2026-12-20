// Formatting for the admin console. Fixed to India time so server and browser render the same text.
const TZ = "Asia/Kolkata";

type D = Date | string | null | undefined;
const toDate = (v: D) => (v ? new Date(v) : null);

export const fmtDate = (v: D) =>
  toDate(v)?.toLocaleDateString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }) ?? "–";

export const fmtDateTime = (v: D) =>
  toDate(v)?.toLocaleString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) ?? "–";

export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** "3 days ago", "in 5 days", "just now". */
export function ago(v: D, now = Date.now()) {
  const d = toDate(v);
  if (!d) return "never";
  const s = Math.round((d.getTime() - now) / 1000);
  const abs = Math.abs(s);
  const fmt = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 60) return "just now";
  if (abs < 3600) return fmt.format(Math.round(s / 60), "minute");
  if (abs < 86400) return fmt.format(Math.round(s / 3600), "hour");
  if (abs < 86400 * 45) return fmt.format(Math.round(s / 86400), "day");
  if (abs < 86400 * 400) return fmt.format(Math.round(s / (86400 * 30)), "month");
  return fmt.format(Math.round(s / (86400 * 365)), "year");
}

export const STATUS_LABEL: Record<string, string> = {
  trialing: "Trial",
  trial_ended: "Trial ended",
  active: "Active",
  past_due: "Payment failed",
  cancelled: "Cancelled",
  suspended: "Suspended",
};
export const STATUS_TONE: Record<string, string> = {
  trialing: "blue",
  trial_ended: "amber",
  active: "green",
  past_due: "amber",
  cancelled: "",
  suspended: "red",
};

/** The status to show: a trial whose end date has passed reads as "Trial ended". */
export function displayStatus(a: { status: string; trialEndsAt: D }, now = Date.now()) {
  if (a.status === "trialing" && a.trialEndsAt && new Date(a.trialEndsAt).getTime() < now) return "trial_ended";
  return a.status;
}

export const PAYMENT_TONE: Record<string, string> = { captured: "green", failed: "red", refunded: "violet", authorized: "blue" };

/** Builds a URL with the current filters plus overrides; empty values are dropped. */
export function withParams(base: string, current: Record<string, string | undefined>, over: Record<string, string | number | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...over })) if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  const q = p.toString();
  return q ? `${base}?${q}` : base;
}
