import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { expect } from "./expect";
import { accountAccess, GRACE_DAYS } from "@/lib/plans";
import { verifyCheckoutSignature, verifyWebhookSignature } from "@/lib/razorpay";

const DAY = 86400000;
const now = new Date("2026-12-19T12:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * DAY);

describe("accountAccess", () => {
  it("allows a running trial and blocks an expired one", () => {
    expect(accountAccess({ plan: "trial", status: "trialing", trialEndsAt: at(3), currentPeriodEnd: null }, now).active).toBe(true);
    expect(accountAccess({ plan: "trial", status: "trialing", trialEndsAt: at(-1), currentPeriodEnd: null }, now).active).toBe(false);
  });
  it("gives past-due accounts a grace period", () => {
    const base = { plan: "growth", status: "past_due", trialEndsAt: null };
    expect(accountAccess({ ...base, currentPeriodEnd: at(-(GRACE_DAYS - 1)) }, now).active).toBe(true);
    expect(accountAccess({ ...base, currentPeriodEnd: at(-(GRACE_DAYS + 1)) }, now).active).toBe(false);
  });
  it("expires manually granted active periods", () => {
    const base = { plan: "starter", status: "active", trialEndsAt: null };
    expect(accountAccess({ ...base, currentPeriodEnd: at(10) }, now).active).toBe(true);
    expect(accountAccess({ ...base, currentPeriodEnd: at(-(GRACE_DAYS + 1)) }, now).active).toBe(false);
  });
  it("keeps cancelled accounts until period end, and blocks suspended ones", () => {
    expect(accountAccess({ plan: "growth", status: "cancelled", trialEndsAt: null, currentPeriodEnd: at(5) }, now).active).toBe(true);
    expect(accountAccess({ plan: "growth", status: "cancelled", trialEndsAt: null, currentPeriodEnd: at(-1) }, now).active).toBe(false);
    expect(accountAccess({ plan: "agency", status: "suspended", trialEndsAt: null, currentPeriodEnd: at(30) }, now).active).toBe(false);
  });
});

describe("Razorpay signatures", () => {
  it("verifies checkout signatures", () => {
    const sig = createHmac("sha256", "s3cret").update("pay_1|sub_1").digest("hex");
    expect(verifyCheckoutSignature("pay_1", "sub_1", sig, "s3cret")).toBe(true);
    expect(verifyCheckoutSignature("pay_1", "sub_2", sig, "s3cret")).toBe(false);
  });
  it("verifies webhook signatures over the raw body", () => {
    const body = '{"event":"subscription.charged"}';
    const sig = createHmac("sha256", "whsec").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "whsec")).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, "whsec")).toBe(false);
    expect(verifyWebhookSignature(body, null, "whsec")).toBe(false);
  });
});
