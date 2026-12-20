import { test } from "node:test";
import { expect } from "./expect";
import { ago, displayStatus, inr, withParams } from "../lib/adminFormat";
import { actionLabel } from "../lib/admin";

const NOW = Date.parse("2026-12-20T10:00:00Z");

test("a trial past its end date reads as trial ended", () => {
  expect(displayStatus({ status: "trialing", trialEndsAt: "2026-12-19T00:00:00Z" }, NOW)).toBe("trial_ended");
  expect(displayStatus({ status: "trialing", trialEndsAt: "2026-12-25T00:00:00Z" }, NOW)).toBe("trialing");
  expect(displayStatus({ status: "active", trialEndsAt: "2026-12-01T00:00:00Z" }, NOW)).toBe("active");
});

test("relative times read naturally", () => {
  expect(ago(null, NOW)).toBe("never");
  expect(ago(new Date(NOW - 20_000), NOW)).toBe("just now");
  expect(ago(new Date(NOW - 3 * 86400_000), NOW)).toBe("3 days ago");
  expect(ago(new Date(NOW + 2 * 3600_000), NOW)).toBe("in 2 hours");
});

test("rupees use Indian grouping", () => {
  expect(inr(150000)).toBe("₹1,50,000");
});

test("filter links keep other filters and drop empty ones", () => {
  expect(withParams("/admin/accounts", { q: "spice", status: "active" }, { page: 2 })).toBe("/admin/accounts?q=spice&status=active&page=2");
  expect(withParams("/admin/accounts", { q: "spice", status: "active" }, { status: undefined })).toBe("/admin/accounts?q=spice");
  expect(withParams("/admin/accounts", {}, {})).toBe("/admin/accounts");
});

test("admin actions have readable labels", () => {
  expect(actionLabel("admin.account_trial")).toBe("Extended trial");
  expect(actionLabel("billing.plan_changed")).toBe("plan changed");
});
