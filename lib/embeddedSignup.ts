// WhatsApp Embedded Signup (Meta, version 4): customers connect their own number from Settings
// through Meta's popup, without copying IDs or tokens.
//
// Flow: the browser opens Meta's popup with FB.login({ config_id, response_type: "code" }).
// Meta posts the new number's IDs to the page (a "WA_EMBEDDED_SIGNUP" message) and hands the
// login callback a one-time code. The server then, within 5 minutes:
//   1. exchanges the code for a business token (GET /oauth/access_token),
//   2. checks the number belongs to that WhatsApp Business Account,
//   3. subscribes our app to the account's webhooks (POST /{waba}/subscribed_apps),
//   4. registers the number for the Cloud API with a two-step PIN (POST /{phone}/register).
import { randomInt } from "node:crypto";

export type SignupConfig = { appId: string; configId: string; graphVersion: string };

/** Embedded Signup needs the Meta app ID, the Facebook Login for Business configuration ID and the app secret. */
export function signupConfig(env: Record<string, string | undefined> = process.env): SignupConfig | null {
  const appId = env.META_APP_ID?.trim();
  const configId = env.WHATSAPP_SIGNUP_CONFIG_ID?.trim();
  if (!appId || !configId || !env.WHATSAPP_APP_SECRET?.trim()) return null;
  return { appId, configId, graphVersion: env.GRAPH_API_VERSION?.trim() || "v23.0" };
}

export { cancelText, isMetaOrigin, parseSignupMessage, type SignupEvent } from "./signupMessage";

/** A 6-digit two-step verification PIN. */
export const newPin = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

type Fetch = typeof fetch;

async function call<T>(fetchFn: Fetch, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchFn(url, { cache: "no-store", signal: AbortSignal.timeout(30000), ...init });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; error_user_msg?: string } };
  if (!res.ok) throw new Error(json.error?.error_user_msg || json.error?.message || `Meta returned ${res.status}`);
  return json as T;
}

export type SignupResult = {
  token: string;
  pin: string;
  registered: boolean;
  /** Set when the number was connected but Meta refused to register it. */
  warning: string;
  displayNumber: string;
  verifiedName: string;
};

export async function completeSignup(
  input: { code: string; phoneNumberId: string; wabaId: string },
  cfg: SignupConfig & { appSecret: string },
  fetchFn: Fetch = fetch
): Promise<SignupResult> {
  const g = `https://graph.facebook.com/${cfg.graphVersion}`;

  // 1. The code is good for 5 minutes and only once.
  const q = new URLSearchParams({ client_id: cfg.appId, client_secret: cfg.appSecret, code: input.code });
  let token: string;
  try {
    const r = await call<{ access_token?: string }>(fetchFn, `${g}/oauth/access_token?${q}`);
    if (!r.access_token) throw new Error("Meta sent no access token.");
    token = r.access_token;
  } catch (e) {
    throw new Error(`Meta didn't accept the sign-in (${(e as Error).message}). Please start again.`);
  }
  const auth = { Authorization: `Bearer ${token}` };

  // 2. The IDs come from the browser, so check the number really is in that WhatsApp account.
  const nums = await call<{ data?: { id: string; display_phone_number?: string; verified_name?: string }[] }>(
    fetchFn,
    `${g}/${input.wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`,
    { headers: auth }
  );
  const phone = nums.data?.find((n) => n.id === input.phoneNumberId);
  if (!phone) throw new Error("That phone number isn't in the WhatsApp account you just set up. Please start again.");

  // 3. Without this, sending works but replies never reach Relay.
  await call(fetchFn, `${g}/${input.wabaId}/subscribed_apps`, { method: "POST", headers: auth });

  // 4. Register for the Cloud API. A number that is already registered with its own PIN is refused,
  //    which isn't fatal: it can still send, and the owner can sort the PIN out in WhatsApp Manager.
  const pin = newPin();
  let registered = true;
  let warning = "";
  try {
    await call(fetchFn, `${g}/${input.phoneNumberId}/register`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
    });
  } catch (e) {
    registered = false;
    warning = `Connected, but Meta didn't register the number: ${(e as Error).message}`;
  }

  return {
    token,
    pin,
    registered,
    warning,
    displayNumber: phone.display_phone_number ?? "",
    verifiedName: phone.verified_name ?? "",
  };
}
