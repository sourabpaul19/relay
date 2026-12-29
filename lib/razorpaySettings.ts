// Where Razorpay keys come from: the admin console (Billing settings), or the RAZORPAY_* environment
// variables for anything not entered there. Test and live keys are kept side by side; one is active.
import { prisma } from "./db";
import { tryDecrypt } from "./crypto";

export type RzMode = "test" | "live";
export type RzConfig = {
  mode: RzMode;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** Saved in the console but unreadable: the server's encryption key was changed. */
  unreadable: boolean;
  fromEnv: boolean;
};
export type RzSettings = { active: RzMode; test: RzConfig; live: RzConfig; testers: string[]; envMode: RzMode | null };

type Row = {
  keyId: string;
  keySecret: string;
  webhookSecret: string | null;
};
type Env = Record<string, string | undefined>;

export const isMode = (v: unknown): v is RzMode => v === "test" || v === "live";
export const modeOfKey = (keyId: string | undefined): RzMode | null =>
  keyId?.startsWith("rzp_test_") ? "test" : keyId?.startsWith("rzp_live_") ? "live" : null;

/** One mode's settings. The environment only fills gaps when it holds the same key. */
export function resolveConfig(mode: RzMode, row: Row | null | undefined, env: Env): RzConfig {
  const e = (k: string) => env[k]?.trim() ?? "";
  const useEnv = modeOfKey(e("RAZORPAY_KEY_ID")) === mode && (!row || row.keyId === e("RAZORPAY_KEY_ID"));
  const pick = (saved: string | null | undefined, k: string) => saved || (useEnv ? e(k) : "");
  const keySecret = tryDecrypt(row?.keySecret);
  const webhookSecret = tryDecrypt(row?.webhookSecret);
  return {
    mode,
    keyId: pick(row?.keyId, "RAZORPAY_KEY_ID"),
    keySecret: pick(keySecret, "RAZORPAY_KEY_SECRET"),
    webhookSecret: pick(webhookSecret, "RAZORPAY_WEBHOOK_SECRET"),
    unreadable: !!((row?.keySecret && !keySecret) || (row?.webhookSecret && !webhookSecret)),
    fromEnv: useEnv && !row,
  };
}

export const parseTesters = (v: string) => [...new Set(v.toLowerCase().split(/[\s,;]+/).filter(Boolean))];

export async function loadRazorpay(env: Env = process.env): Promise<RzSettings> {
  const [rows, settings] = await Promise.all([
    prisma.razorpayKeys.findMany(),
    prisma.platformSetting.findMany({ where: { key: { in: ["razorpay.mode", "razorpay.testers"] } } }),
  ]);
  const val = (k: string) => settings.find((s) => s.key === k)?.value;
  const envMode = modeOfKey(env.RAZORPAY_KEY_ID?.trim());
  const saved = val("razorpay.mode");
  return {
    active: isMode(saved) ? saved : envMode ?? "test",
    test: resolveConfig("test", rows.find((r) => r.mode === "test"), env),
    live: resolveConfig("live", rows.find((r) => r.mode === "live"), env),
    testers: parseTesters(val("razorpay.testers") ?? ""),
    envMode,
  };
}

export const saveSetting = (key: string, value: string) =>
  prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });

export const hasKeys = (c: RzConfig) => !!(c.keyId && c.keySecret);

/** What's still needed before this mode can take payments. */
export function missingParts(c: RzConfig) {
  const out: string[] = [];
  if (!c.keyId) out.push("Key ID");
  if (!c.keySecret) out.push("Key secret");
  if (!c.webhookSecret) out.push("Webhook secret");
  return out;
}

/**
 * Who can pay online right now. Test payments give real access for no money, so on a production
 * server only the owners the admin listed as testers can make them.
 */
export function checkoutFor(s: RzSettings, email: string, production = process.env.NODE_ENV === "production"): RzMode | "closed" {
  if (!hasKeys(s[s.active])) return "closed";
  if (s.active === "live") return "live";
  return !production || s.testers.includes(email.toLowerCase()) ? "test" : "closed";
}

type SubAccount = { razorpaySubscriptionId: string | null; razorpayMode: string | null; status: string; currentPeriodEnd: Date | null };

/** Which keys an account's subscription belongs to. Older ones have no record: they used the environment's keys. */
export const accountMode = (s: Pick<RzSettings, "active" | "envMode">, a: Pick<SubAccount, "razorpayMode">): RzMode =>
  isMode(a.razorpayMode) ? a.razorpayMode : s.envMode ?? s.active;

/** Paid for with real money or granted by an admin: a test payment must never replace it. */
export const hasRealAccess = (s: Pick<RzSettings, "active" | "envMode">, a: SubAccount, now = new Date()) =>
  // Someone who cancelled keeps the time they paid for.
  (a.status === "active" || a.status === "past_due" || (a.status === "cancelled" && !!a.currentPeriodEnd && a.currentPeriodEnd > now)) &&
  !(a.razorpaySubscriptionId && accountMode(s, a) === "test");
