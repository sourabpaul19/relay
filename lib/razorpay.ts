// Razorpay Subscriptions API client (https://razorpay.com/docs/api/payments/subscriptions/).
import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "./errors";

/** The keys to call Razorpay with (see lib/razorpaySettings.ts). */
export type RzKeys = { keyId: string; keySecret: string };

/** Longest we wait for Razorpay, including reading its reply. */
const TIMEOUT_MS = 15_000;

/** Razorpay answered, and said no. */
export class RazorpayError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
/** The keys work, but this account has nothing with that ID. */
export const isNotFound = (e: unknown) =>
  e instanceof RazorpayError && (e.status === 404 || (e.status === 400 && /does not exist|not found|invalid id/i.test(e.message)));

async function rz<T>(keys: RzKeys, path: string, method = "GET", body?: unknown): Promise<T> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    return await request<T>(keys, path, method, body, signal);
  } catch (e) {
    if (!signal.aborted) throw e;
    console.error(`Razorpay timed out: ${method} ${path}`);
    throw new HttpError(504, "Razorpay is taking too long to respond. Please try again in a minute.");
  }
}

async function request<T>(keys: RzKeys, path: string, method: string, body: unknown, signal: AbortSignal): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    signal,
    headers: {
      Authorization: "Basic " + Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64"),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = await res.json().catch(() => {
    signal.throwIfAborted(); // a reply cut off by the timeout isn't an empty reply
    return {};
  });
  if (!res.ok) {
    throw new RazorpayError(res.status, (json as { error?: { description?: string } }).error?.description || `Razorpay error ${res.status}`);
  }
  return json as T;
}

export type RzSubscription = {
  id: string;
  plan_id: string;
  status: string;
  current_end: number | null;
  short_url?: string;
  notes?: Record<string, string>;
};

export function createSubscription(keys: RzKeys, planId: string, notes: Record<string, string>) {
  return rz<RzSubscription>(keys, "/subscriptions", "POST", {
    plan_id: planId,
    total_count: 120, // up to 10 years of monthly billing
    quantity: 1,
    customer_notify: 1,
    notes,
  });
}

export function cancelSubscription(keys: RzKeys, id: string, atCycleEnd: boolean) {
  return rz<RzSubscription>(keys, `/subscriptions/${id}/cancel`, "POST", { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
}

export function fetchSubscription(keys: RzKeys, id: string) {
  return rz<RzSubscription>(keys, `/subscriptions/${id}`);
}

export type RzPlan = { id: string; period: string; interval: number; item: { amount: number; currency: string } };

export function fetchPlan(keys: RzKeys, id: string) {
  return rz<RzPlan>(keys, `/plans/${id}`);
}

/** Razorpay can't edit or delete plans, so a new price means a new plan. */
export function createPlan(keys: RzKeys, p: { name: string; amount: number; description: string; notes: Record<string, string> }) {
  return rz<RzPlan>(keys, "/plans", "POST", {
    period: "monthly",
    interval: 1,
    item: { name: p.name, amount: p.amount, currency: "INR", description: p.description || undefined },
    notes: p.notes,
  });
}

/** Fails unless Razorpay accepts the keys. */
export async function checkKeys(keys: RzKeys) {
  await rz(keys, "/plans?count=1");
}

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Signature returned by Checkout after a subscription's first payment. */
export function verifyCheckoutSignature(paymentId: string, subscriptionId: string, signature: string, secret: string) {
  if (!secret) return false;
  const expected = createHmac("sha256", secret).update(`${paymentId}|${subscriptionId}`).digest("hex");
  return safeEqualHex(expected, signature || "");
}

/** X-Razorpay-Signature on webhooks: HMAC-SHA256 of the raw body with the webhook secret. */
export function verifyWebhookSignature(raw: string, signature: string | null, secret: string) {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  return safeEqualHex(expected, signature);
}
