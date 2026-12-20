import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expect } from "./expect";
import { completeSignup, newPin, signupConfig } from "@/lib/embeddedSignup";
import { cancelText, isMetaOrigin, parseSignupMessage } from "@/lib/signupMessage";

const finish = JSON.stringify({
  type: "WA_EMBEDDED_SIGNUP",
  event: "FINISH",
  data: { phone_number_id: "106540352242922", waba_id: "102290129340398", business_id: "2729063490586005" },
});

describe("Embedded Signup messages", () => {
  it("accepts only facebook.com and its subdomains over https", () => {
    expect(isMetaOrigin("https://www.facebook.com")).toBe(true);
    expect(isMetaOrigin("https://web.facebook.com")).toBe(true);
    expect(isMetaOrigin("https://evilfacebook.com")).toBe(false);
    expect(isMetaOrigin("http://www.facebook.com")).toBe(false);
    expect(isMetaOrigin("https://facebook.com.example.net")).toBe(false);
  });
  it("reads a finished signup", () => {
    expect(parseSignupMessage("https://www.facebook.com", finish)).toEqual({
      kind: "finish",
      phoneNumberId: "106540352242922",
      wabaId: "102290129340398",
      businessId: "2729063490586005",
    });
  });
  it("ignores the same message from another site", () => {
    expect(parseSignupMessage("https://example.com", finish)).toBe(null);
  });
  it("ignores other messages and malformed IDs", () => {
    expect(parseSignupMessage("https://www.facebook.com", "not json")).toBe(null);
    expect(parseSignupMessage("https://www.facebook.com", { type: "OTHER" })).toBe(null);
    const bad = JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event: "FINISH", data: { phone_number_id: "1/../x", waba_id: "102290129340398" } });
    expect(parseSignupMessage("https://www.facebook.com", bad)).toBe(null);
  });
  it("reads cancel and error events", () => {
    const c = parseSignupMessage("https://www.facebook.com", JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event: "CANCEL", data: { current_step: "PHONE_NUMBER_SETUP" } }));
    expect(c).toEqual({ kind: "cancel", step: "PHONE_NUMBER_SETUP" });
    expect(cancelText("PHONE_NUMBER_SETUP")).toContain("while adding the phone number");
    const e = parseSignupMessage("https://www.facebook.com", { type: "WA_EMBEDDED_SIGNUP", event: "ERROR", data: { error_message: "Boom", error_code: 524126, session_id: "s1" } });
    expect(e).toEqual({ kind: "error", message: "Boom", code: "524126", sessionId: "s1" });
  });
});

describe("Embedded Signup server steps", () => {
  const cfg = { appId: "111", configId: "222", graphVersion: "v23.0", appSecret: "shh" };
  const input = { code: "CODE", phoneNumberId: "106540352242922", wabaId: "102290129340398" };

  function fakeMeta(over: Record<string, { status: number; body: unknown }> = {}) {
    const calls: { url: string; method: string; body?: string }[] = [];
    const routes: Record<string, { status: number; body: unknown }> = {
      "oauth/access_token": { status: 200, body: { access_token: "BIZ_TOKEN", token_type: "bearer" } },
      "phone_numbers": { status: 200, body: { data: [{ id: input.phoneNumberId, display_phone_number: "+91 98123 45678", verified_name: "Bloom Bakery" }] } },
      "subscribed_apps": { status: 200, body: { success: true } },
      "/register": { status: 200, body: { success: true } },
      ...over,
    };
    const fn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
      const key = Object.keys(routes).find((k) => url.includes(k))!;
      const r = routes[key];
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    return { fn, calls };
  }

  it("exchanges the code, checks the number, subscribes and registers, in that order", async () => {
    const { fn, calls } = fakeMeta();
    const r = await completeSignup(input, cfg, fn);
    expect(r.token).toBe("BIZ_TOKEN");
    expect(r.registered).toBe(true);
    expect(r.displayNumber).toBe("+91 98123 45678");
    expect(r.verifiedName).toBe("Bloom Bakery");
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      "GET /v23.0/oauth/access_token",
      "GET /v23.0/102290129340398/phone_numbers",
      "POST /v23.0/102290129340398/subscribed_apps",
      "POST /v23.0/106540352242922/register",
    ]);
    const q = new URL(calls[0].url).searchParams;
    expect(q.get("client_id")).toBe("111");
    expect(q.get("client_secret")).toBe("shh");
    expect(q.get("code")).toBe("CODE");
    expect(JSON.parse(calls[3].body!)).toEqual({ messaging_product: "whatsapp", pin: r.pin });
  });

  it("refuses a number that isn't in the WhatsApp account", async () => {
    const { fn, calls } = fakeMeta({ phone_numbers: { status: 200, body: { data: [{ id: "999999999" }] } } });
    await assert.rejects(completeSignup(input, cfg, fn), /isn't in the WhatsApp account/);
    expect(calls.some((c) => c.url.includes("subscribed_apps"))).toBe(false);
  });

  it("explains an expired or reused code", async () => {
    const { fn } = fakeMeta({ "oauth/access_token": { status: 400, body: { error: { message: "This authorization code has expired." } } } });
    await assert.rejects(completeSignup(input, cfg, fn), /didn't accept the sign-in \(This authorization code has expired\.\)/);
  });

  it("still connects when Meta refuses to register the number", async () => {
    const { fn } = fakeMeta({ "/register": { status: 400, body: { error: { message: "Two-step verification PIN mismatch" } } } });
    const r = await completeSignup(input, cfg, fn);
    expect(r.registered).toBe(false);
    expect(r.warning).toContain("PIN mismatch");
  });
});

describe("Embedded Signup settings", () => {
  it("needs the app ID, configuration ID and app secret", () => {
    expect(signupConfig({ META_APP_ID: "1", WHATSAPP_SIGNUP_CONFIG_ID: "2" })).toBe(null);
    expect(signupConfig({ META_APP_ID: "1", WHATSAPP_SIGNUP_CONFIG_ID: "2", WHATSAPP_APP_SECRET: "s" })).toEqual({ appId: "1", configId: "2", graphVersion: "v23.0" });
  });
  it("makes 6-digit PINs", () => {
    for (let i = 0; i < 50; i++) assert.match(newPin(), /^\d{6}$/);
  });
});
