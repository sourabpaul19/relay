import { describe, it } from "node:test";
import { expect } from "./expect";
import { chargedPaise, planFeatures, rupees } from "@/lib/plans";
import { parsePlan, planSlug } from "@/lib/planStore";

const ok = { name: " Pro  Plus ", tagline: "", price: "1499", gst: true, active: true, maxWorkspaces: "2", maxSeats: 5, maxContacts: "1000", maxBroadcasts: "100" };
const error = (b: Record<string, unknown>, trial = false) => {
  try { parsePlan(b, trial); return ""; } catch (e) { return (e as Error).message; }
};

describe("Plan prices", () => {
  it("charges GST on top only when it's on, to the exact paisa", () => {
    expect(chargedPaise({ price: 999, gst: true })).toBe(117882);
    expect(chargedPaise({ price: 999, gst: false })).toBe(99900);
    expect(rupees(117882)).toBe("₹1,178.82");
    expect(rupees(99900)).toBe("₹999");
    expect(rupees(294850)).toBe("₹2,948.50");
  });
});

describe("Plan card", () => {
  it("lists the real limits, then the extra lines", () => {
    const f = planFeatures({ limits: { workspaces: 1, seats: 3, contacts: 2000, broadcastsPerMonth: 5000 }, whiteLabel: false, extras: ["Email support"] });
    expect(f).toEqual(["1 WhatsApp number", "3 team members", "2,000 contacts", "5,000 broadcast messages / month", "Email support"]);
    expect(planFeatures({ limits: { workspaces: 25, seats: 1, contacts: 1, broadcastsPerMonth: 1 }, whiteLabel: true, extras: [] })[0]).toBe("25 client workspaces");
  });
});

describe("Saving a plan", () => {
  it("cleans up what was typed", () => {
    const p = parsePlan({ ...ok, extras: "One\n\n One \nTwo" });
    expect(p.name).toBe("Pro Plus");
    expect(p.price).toBe(1499);
    expect(p.extras).toEqual(["One", "Two"]);
  });
  it("refuses bad prices and limits", () => {
    for (const price of ["", "0", "-5", "99.5", "abc", null, 1_000_001]) expect(error({ ...ok, price })).toContain("The price");
    expect(error({ ...ok, maxSeats: 0 })).toContain("Team members");
    expect(error({ ...ok, name: " " })).toContain("name");
  });
  it("keeps the trial free and available", () => {
    const p = parsePlan({ ...ok, popular: true, active: false }, true);
    expect([p.price, p.gst, p.popular, p.active]).toEqual([0, false, false, true]);
  });
  it("gives every plan its own id", () => {
    expect(planSlug("Pro Plus!", [])).toBe("pro-plus");
    expect(planSlug("Trial", ["trial"])).toBe("trial-2");
    expect(planSlug("योजना", [])).toBe("plan");
  });
});
