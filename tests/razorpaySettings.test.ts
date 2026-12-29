import { afterEach, describe, it } from "node:test";
import { expect } from "./expect";
import { encrypt, sameText } from "@/lib/crypto";
import { isNotFound, RazorpayError, verifyCheckoutSignature, verifyWebhookSignature } from "@/lib/razorpay";
import { checkConfig } from "@/lib/razorpayAdmin";
import { accountMode, checkoutFor, hasRealAccess, missingParts, modeOfKey, parseTesters, resolveConfig, type RzSettings } from "@/lib/razorpaySettings";
import { workspaceVerifyToken } from "@/lib/webhookIntake";

process.env.AUTH_SECRET ||= "test-secret-that-is-long-enough-123";

const env = {
  RAZORPAY_KEY_ID: "rzp_test_env", RAZORPAY_KEY_SECRET: "env-secret", RAZORPAY_WEBHOOK_SECRET: "env-hook",
};
const row = (o = {}) => ({ keyId: "rzp_test_saved", keySecret: encrypt("saved"), webhookSecret: null, ...o });
const settings = (o: Partial<RzSettings> = {}): RzSettings => ({
  active: "test", test: resolveConfig("test", null, env), live: resolveConfig("live", null, env), testers: ["tester@example.com"], envMode: "test", ...o,
});

describe("Razorpay settings", () => {
  it("uses environment keys only for the mode they belong to", () => {
    expect(modeOfKey("rzp_live_x")).toBe("live");
    expect(modeOfKey("nonsense")).toBe(null);
    expect(resolveConfig("test", null, env).keySecret).toBe("env-secret");
    expect(resolveConfig("live", null, env).keyId).toBe("");
    expect(missingParts(resolveConfig("live", null, env)).length).toBe(3);
  });
  it("never mixes saved keys with another key's environment values", () => {
    const c = resolveConfig("test", row(), env);
    expect(c.keySecret).toBe("saved");
    expect(c.webhookSecret).toBe("");
    expect(resolveConfig("test", row({ keyId: "rzp_test_env" }), env).webhookSecret).toBe("env-hook");
  });
  it("reports secrets it can't decrypt", () => {
    const good = encrypt("saved");
    const tampered = good.slice(0, -6) + (good.endsWith("AAAAAA") ? "BBBBBB" : "AAAAAA");
    const c = resolveConfig("test", row({ keySecret: tampered }), env);
    expect(c.unreadable).toBe(true);
    expect(c.keySecret).toBe("");
  });
  it("lets only testers use test checkout in production", () => {
    expect(checkoutFor(settings(), "Tester@example.com", true)).toBe("test");
    expect(checkoutFor(settings(), "someone@example.com", true)).toBe("closed");
    expect(checkoutFor(settings(), "someone@example.com", false)).toBe("test");
    expect(checkoutFor(settings({ active: "live" }), "tester@example.com", false)).toBe("closed");
    const live = { ...settings().test, mode: "live" as const };
    expect(checkoutFor(settings({ active: "live", live }), "someone@example.com", true)).toBe("live");
    expect(parseTesters("A@b.co, a@b.co\nc@d.co").join()).toBe("a@b.co,c@d.co");
  });
  it("protects real access from test payments", () => {
    const s = settings({ envMode: "live" });
    const a = { status: "active", razorpaySubscriptionId: "sub_1", razorpayMode: "test", currentPeriodEnd: null };
    expect(hasRealAccess(s, a)).toBe(false);
    expect(hasRealAccess(s, { ...a, razorpayMode: "live" })).toBe(true);
    expect(hasRealAccess(s, { ...a, razorpayMode: null })).toBe(true);
    expect(hasRealAccess(s, { ...a, razorpaySubscriptionId: null, razorpayMode: null })).toBe(true);
    expect(hasRealAccess(s, { ...a, status: "trialing", razorpaySubscriptionId: null, razorpayMode: null })).toBe(false);
    const cancelled = { ...a, status: "cancelled", razorpayMode: "live" };
    expect(hasRealAccess(s, { ...cancelled, currentPeriodEnd: new Date(Date.now() + 1e6) })).toBe(true);
    expect(hasRealAccess(s, { ...cancelled, currentPeriodEnd: new Date(Date.now() - 1e6) })).toBe(false);
    expect(accountMode(s, { razorpayMode: null })).toBe("live");
  });
  it("rejects every signature when no secret is set", () => {
    expect(verifyWebhookSignature("{}", "abc", "")).toBe(false);
    expect(verifyCheckoutSignature("p", "s", "abc", "")).toBe(false);
  });
});

describe("Check with Razorpay", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });
  it("doesn't call Razorpay without keys", async () => {
    globalThis.fetch = (async () => { throw new Error("called"); }) as typeof fetch;
    const r = await checkConfig(resolveConfig("live", null, env));
    expect(r.problems.length).toBe(1);
    expect(r.problems[0]).toContain("Key ID, Key secret, Webhook secret");
  });
  it("reports keys Razorpay refuses", async () => {
    globalThis.fetch = (async () => Response.json({ error: { description: "Authentication failed" } }, { status: 401 })) as typeof fetch;
    const r = await checkConfig(settings().test);
    expect(r.problems.join()).toContain("Authentication failed");
  });
  it("tells a missing plan from a refused key", () => {
    expect(isNotFound(new RazorpayError(400, "The id provided does not exist"))).toBe(true);
    expect(isNotFound(new RazorpayError(401, "Authentication failed"))).toBe(false);
    expect(isNotFound(new Error("timeout"))).toBe(false);
  });
});

describe("Workspace verify token", () => {
  it("is stable and different for each workspace", () => {
    expect(workspaceVerifyToken("a")).toBe(workspaceVerifyToken("a"));
    expect(sameText(workspaceVerifyToken("a"), workspaceVerifyToken("b"))).toBe(false);
  });
});
