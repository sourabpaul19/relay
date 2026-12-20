import { describe, it } from "node:test";
import { expect } from "./expect";
import { isBusinessHours, keywordMatch, personalize } from "@/lib/messaging";

describe("keywordMatch", () => {
  const contains = { keywords: "hi, price,order now", matchType: "contains" };
  it("matches whole words and phrases, case-insensitively", () => {
    expect(keywordMatch(contains, "Hi there")).toBe(true);
    expect(keywordMatch(contains, "what's the PRICE?")).toBe(true);
    expect(keywordMatch(contains, "I want to order now please")).toBe(true);
  });
  it("does not match inside other words", () => {
    expect(keywordMatch(contains, "this is fine")).toBe(false);
    expect(keywordMatch(contains, "priceless")).toBe(false);
  });
  it("exact mode needs the whole message", () => {
    const exact = { keywords: "menu", matchType: "exact" };
    expect(keywordMatch(exact, " MENU ")).toBe(true);
    expect(keywordMatch(exact, "menu please")).toBe(false);
  });
  it("handles regex characters in keywords", () => {
    expect(keywordMatch({ keywords: "c++", matchType: "contains" }, "do you teach c++ ?")).toBe(true);
  });
});

describe("personalize", () => {
  const c = { name: "Asha Rao", company: "Rao & Co", phone: "919800000000", email: "" };
  it("fills contact and business fields", () => {
    expect(personalize("Hi {{first_name}} from {{ business }}", c, { name: "Bloom" })).toBe("Hi Asha from Bloom");
  });
  it("falls back when the name is unknown", () => {
    expect(personalize("Hi {{first_name}}", { ...c, name: "" }, { name: "Bloom" })).toBe("Hi there");
  });
});

describe("isBusinessHours", () => {
  const ws = { timezone: "Asia/Kolkata", hoursStart: 9, hoursEnd: 18, workingDays: "1,2,3,4,5,6" };
  it("uses the workspace timezone", () => {
    // Monday 2026-12-14 04:00 UTC = 09:30 IST
    expect(isBusinessHours(ws, new Date("2026-12-14T04:00:00Z"))).toBe(true);
    // Monday 03:00 UTC = 08:30 IST
    expect(isBusinessHours(ws, new Date("2026-12-14T03:00:00Z"))).toBe(false);
  });
  it("respects working days", () => {
    // Sunday 2026-12-13 06:00 UTC = 11:30 IST
    expect(isBusinessHours(ws, new Date("2026-12-13T06:00:00Z"))).toBe(false);
  });
});
