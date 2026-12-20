import { describe, it } from "node:test";
import { expect } from "./expect";
import { safePath } from "@/lib/safePath";

describe("reminder email links", () => {
  it("only follows same-site paths after sign-in or from email links", () => {
    expect(safePath("/inbox?c=abc")).toBe("/inbox?c=abc");
    expect(safePath("/go?ws=1&to=%2Ftasks")).toBe("/go?ws=1&to=%2Ftasks");
    expect(safePath("//evil.example/x")).toBe("/dashboard");
    expect(safePath("/\\evil.example")).toBe("/dashboard");
    expect(safePath("https://evil.example")).toBe("/dashboard");
    expect(safePath("javascript:alert(1)")).toBe("/dashboard");
    expect(safePath(null)).toBe("/dashboard");
  });

  it("signs unsubscribe links per person and email type", async () => {
    const { unsubscribeUrl, verifyUnsubscribe } = await import("@/lib/reminderEmails");
    const q = new URL(unsubscribeUrl("user_1", "digest")).searchParams;
    expect(q.get("k")).toBe("digest");
    expect(verifyUnsubscribe("user_1", "digest", q.get("s")!)).toBe(true);
    expect(verifyUnsubscribe("user_2", "digest", q.get("s")!)).toBe(false); // someone else's link
    expect(verifyUnsubscribe("user_1", "reminders", q.get("s")!)).toBe(false); // other email type
    expect(verifyUnsubscribe("user_1", "digest", "")).toBe(false);
    expect(verifyUnsubscribe("user_1", "everything", q.get("s")!)).toBe(false);
  });
});

describe("morning summary timing", () => {
  it("works out the local date and hour in the workspace's timezone", async () => {
    const { localParts } = await import("@/lib/reminderEmails");
    const at = new Date("2026-12-19T02:45:00Z"); // 8:15 AM in India, still 18 Dec in New York
    expect(localParts(at, "Asia/Kolkata")).toEqual({ day: "2026-12-19", hour: 8, minute: 15, second: 0 });
    expect(localParts(at, "America/New_York").day).toBe("2026-12-18");
    expect(localParts(at, "Not/AZone").day).toBe("2026-12-19"); // bad timezone falls back to UTC
  });
});
