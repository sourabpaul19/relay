// Razorpay Subscriptions API client (https://razorpay.com/docs/api/payments/subscriptions/).
import { createHmac, timingSafeEqual } from "node:crypto";

const KEY_ID = () => process.env.RAZORPAY_KEY_ID || "";
const KEY_SECRET = () => process.env.RAZORPAY_KEY_SECRET || "";

export const billingConfigured = () => !!(KEY_ID() && KEY_SECRET());
export const publicKeyId = () => KEY_ID();

async function rz<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: "Basic " + Buffer.from(`${KEY_ID()}:${KEY_SECRET()}`).toString("base64"),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((json as { error?: { description?: string } }).error?.description || `Razorpay error ${res.status}`);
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

export function createSubscription(planId: string, notes: Record<string, string>) {
  return rz<RzSubscription>("/subscriptions", "POST", {
    plan_id: planId,
    total_count: 120, // up to 10 years of monthly billing
    quantity: 1,
    customer_notify: 1,
    notes,
  });
}

export function cancelSubscription(id: string, atCycleEnd: boolean) {
  return rz<RzSubscription>(`/subscriptions/${id}/cancel`, "POST", { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
}

export function fetchSubscription(id: string) {
  return rz<RzSubscription>(`/subscriptions/${id}`);
}

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Signature returned by Checkout after a subscription's first payment. */
export function verifyCheckoutSignature(paymentId: string, subscriptionId: string, signature: string, secret = KEY_SECRET()) {
  const expected = createHmac("sha256", secret).update(`${paymentId}|${subscriptionId}`).digest("hex");
  return safeEqualHex(expected, signature || "");
}

/** X-Razorpay-Signature on webhooks: HMAC-SHA256 of the raw body with the webhook secret. */
export function verifyWebhookSignature(raw: string, signature: string | null, secret = process.env.RAZORPAY_WEBHOOK_SECRET || "") {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  return safeEqualHex(expected, signature);
}
