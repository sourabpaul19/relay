import { describe, it } from "node:test";
import { expect } from "./expect";
import type { Plan } from "@/lib/plans";
import { computePlatformReport, monthKey, monthList, monthStart, parseMonths, type RawAccount, type RawInput } from "@/lib/platformReports";

const DAY = 86400000;
const now = new Date("2026-12-19T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);

const acct = (o: Partial<RawAccount> & { id: string }): RawAccount => ({
  name: o.id,
  plan: "trial",
  status: "trialing",
  createdAt: ago(5),
  trialEndsAt: null,
  currentPeriodEnd: null,
  ownerName: "Owner",
  ownerEmail: `${o.id}@example.com`,
  ownerLastLogin: null,
  workspaceIds: [`${o.id}-ws`],
  connectedWorkspaces: 1,
  seats: 1,
  ...o,
});
const plan = (id: string, price: number, workspaces: number, seats: number, contacts: number, broadcastsPerMonth: number): Plan => ({
  id, name: id[0].toUpperCase() + id.slice(1), price, gst: true, tagline: "", limits: { workspaces, seats, contacts, broadcastsPerMonth },
  whiteLabel: id === "agency", extras: [], popular: false, active: true,
});
const plans = [plan("trial", 0, 1, 3, 500, 500), plan("starter", 999, 1, 3, 2000, 5000), plan("growth", 2499, 3, 10, 15000, 30000), plan("agency", 6999, 25, 50, 100000, 200000)];
const input = (o: Partial<RawInput>): RawInput => ({
  plans,
  accounts: [],
  payments: [],
  messages: [],
  lastMessageAt: {},
  contacts: {},
  broadcastsThisMonth: {},
  ...o,
});

describe("month helpers", () => {
  it("buckets by India time, so 31 Dec 20:00 UTC is already January", () => {
    expect(monthKey(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01");
    expect(monthKey(new Date("2026-12-31T18:00:00Z"))).toBe("2026-12");
  });
  it("lists months oldest first across a year boundary", () => {
    expect(monthList(new Date("2027-02-10T12:00:00Z"), 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
  it("starts a month at local midnight", () => {
    expect(monthStart("2026-12").toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });
  it("accepts only the offered period lengths", () => {
    expect(parseMonths("6")).toBe(6);
    expect(parseMonths("7")).toBe(12);
    expect(parseMonths(null)).toBe(12);
  });
});

describe("computePlatformReport", () => {
  it("doesn't count test-mode subscriptions as paying", () => {
    const r = computePlatformReport(input({ accounts: [acct({ id: "t", plan: "growth", status: "active", test: true })] }), now, 6);
    expect(r.totals.mrr).toBe(0);
  });
  it("counts what a subscriber really pays, not today's price", () => {
    const r = computePlatformReport(input({ accounts: [acct({ id: "o", plan: "growth", status: "active", pays: 1999 }), acct({ id: "n", plan: "growth", status: "active" })] }), now, 6);
    expect(r.totals.mrr).toBe(1999 + 2499);
  });
  const raw = input({
    accounts: [
      acct({ id: "a", plan: "growth", status: "active", createdAt: ago(200) }),
      acct({ id: "b", plan: "starter", status: "past_due", createdAt: ago(100) }),
      acct({ id: "c", plan: "trial", status: "trialing", createdAt: ago(12), trialEndsAt: new Date(now.getTime() + 2 * DAY) }),
      acct({ id: "d", plan: "trial", status: "trialing", createdAt: ago(40), trialEndsAt: ago(26), connectedWorkspaces: 0 }),
      acct({ id: "e", plan: "agency", status: "cancelled", createdAt: ago(60) }),
    ],
    payments: [
      { accountId: "a", amount: 249900, createdAt: ago(150), razorpayPaymentId: "p1", plan: "growth" },
      { accountId: "a", amount: 249900, createdAt: ago(10), razorpayPaymentId: "p2", plan: "growth" },
      { accountId: "b", amount: 99900, createdAt: ago(70), razorpayPaymentId: "p3", plan: "starter" },
      { accountId: "e", amount: 699900, createdAt: ago(45), razorpayPaymentId: "p4", plan: "agency" },
    ],
    messages: [
      { workspaceId: "a-ws", direction: "in", n: 40 },
      { workspaceId: "a-ws", direction: "out", n: 30 },
      { workspaceId: "c-ws", direction: "in", n: 5 },
      { workspaceId: "ghost-ws", direction: "in", n: 99 },
    ],
    lastMessageAt: { "a-ws": ago(1), "b-ws": ago(20), "c-ws": ago(2) },
    contacts: { "a-ws": 14000, "c-ws": 10 },
    broadcastsThisMonth: { "a-ws": 100 },
  });
  const r = computePlatformReport(raw, now, 12);

  it("counts MRR only for active and past-due accounts", () => {
    expect(r.totals.mrr).toBe(2499 + 999);
    expect(r.totals.arr).toBe((2499 + 999) * 12);
    expect(r.totals.paying).toBe(2);
    expect(r.totals.arpa).toBe(Math.round((2499 + 999) / 2));
  });

  it("splits revenue and first payments into months", () => {
    expect(r.monthly.length).toBe(12);
    expect(r.totals.revenue).toBe(2499 + 2499 + 999 + 6999);
    expect(r.monthly.reduce((s, m) => s + m.newPaying, 0)).toBe(3);
    expect(r.monthly[r.monthly.length - 1].revenue).toBe(2499);
  });

  it("measures trial conversion on finished trials only", () => {
    // In the 12-month cohort: a, b, e paid; d's trial ended unpaid; c is still on trial and is left out.
    expect(r.totals.conversionOf).toBe(4);
    expect(r.totals.conversion).toBe(3 / 4);
  });

  it("adds up messages per account and ignores unknown workspaces", () => {
    const a = r.accounts.find((x) => x.id === "a")!;
    expect(a.messagesIn).toBe(40);
    expect(a.messagesOut).toBe(30);
    expect(r.totals.messagesIn).toBe(45);
    expect(r.accounts[0].id).toBe("a"); // busiest first
  });

  it("flags accounts that need attention", () => {
    const flags = (id: string) => r.accounts.find((x) => x.id === id)!.flags;
    expect(flags("a")).toEqual(["near_limit"]); // 14,000 of 15,000 contacts
    expect(flags("b")).toEqual(["payment_failed", "at_risk"]); // last message 20 days ago
    expect(flags("c")).toEqual(["trial_ending"]);
    expect(flags("d")).toEqual(["never_used"]);
    expect(flags("e")).toEqual([]);
    expect(r.flagCounts.at_risk).toBe(1);
  });

  it("breaks accounts down by plan", () => {
    const growth = r.plans.find((p) => p.plan === "growth")!;
    expect(growth).toMatchObject({ accounts: 1, paying: 1, mrr: 2499 });
    const agency = r.plans.find((p) => p.plan === "agency")!;
    expect(agency).toMatchObject({ accounts: 1, paying: 0, cancelled: 1, mrr: 0 });
  });

  it("counts accounts active in the last 7 days", () => {
    expect(r.totals.active7).toBe(2); // a and c
  });
});
