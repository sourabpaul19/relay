// CSV downloads for platform admins: ?type=monthly|plans|accounts|payments|users&months=3|6|12
import { handler } from "@/lib/api";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { csvResponse } from "@/lib/csv";
import { computePlatformReport, loadPlatformInput, monthKey, parseMonths, REPORT_TZ } from "@/lib/platformReports";

// Dates in India time, like the page.
const ymd = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("en-CA", { timeZone: REPORT_TZ }) : "");

export const GET = handler(async (req) => {
  await requireSuperAdmin();
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") || "monthly";
  const months = parseMonths(sp.get("months"));
  if (type === "users") {
    const users = await prisma.user.findMany({
      where: { isSuperAdmin: false },
      orderBy: { createdAt: "desc" },
      select: {
        name: true, email: true, createdAt: true, lastLoginAt: true, disabledAt: true,
        memberships: { select: { role: true, workspace: { select: { name: true, account: { select: { name: true } } } } } },
      },
    });
    return csvResponse(
      [
        ["name", "email", "joined", "last_sign_in", "login_on", "workspaces"],
        ...users.map((u) => [
          u.name, u.email, ymd(u.createdAt), ymd(u.lastLoginAt), u.disabledAt ? "no" : "yes",
          u.memberships.map((m) => `${m.workspace.account.name} / ${m.workspace.name} (${m.role})`).join("; "),
        ]),
      ],
      "relay-users.csv"
    );
  }
  const now = new Date();
  const raw = await loadPlatformInput(now, months);
  const r = computePlatformReport(raw, now, months);
  let rows: unknown[][];
  switch (type) {
    case "monthly":
      rows = [["month", "signups", "new_paying_accounts", "revenue_inr"], ...r.monthly.map((m) => [m.month, m.signups, m.newPaying, m.revenue])];
      break;
    case "plans":
      rows = [
        ["plan", "price_inr", "accounts", "paying", "trialing", "cancelled", "suspended", "mrr_inr"],
        ...r.plans.map((p) => [p.name, p.price, p.accounts, p.paying, p.trialing, p.cancelled, p.suspended, p.mrr]),
      ];
      break;
    case "accounts":
      rows = [
        [
          "account", "owner", "owner_email", "plan", "status", "mrr_inr", "lifetime_revenue_inr", "signed_up", "last_active",
          "workspaces", "whatsapp_connected", "team_members", "team_limit", "contacts", "contacts_limit",
          "broadcasts_this_month", "broadcasts_limit", "messages_received", "messages_sent", "flags",
        ],
        ...r.accounts.map((a) => [
          a.name, a.owner, a.email, a.plan, a.status, a.mrr, a.revenue, ymd(a.createdAt), ymd(a.lastActive),
          a.workspaces, a.connected, a.seats, a.seatsLimit, a.contacts, a.contactsLimit,
          a.broadcastsMonth, a.broadcastsLimit, a.messagesIn, a.messagesOut, a.flags.join(" "),
        ]),
      ];
      break;
    case "payments": {
      const names = new Map(raw.accounts.map((a) => [a.id, a.name]));
      const from = new Set(r.months);
      rows = [
        ["date", "account", "plan", "amount_inr", "razorpay_payment_id"],
        ...raw.payments
          .filter((p) => from.has(monthKey(p.createdAt)))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((p) => [ymd(p.createdAt), names.get(p.accountId) ?? "", p.plan ?? "", p.amount / 100, p.razorpayPaymentId]),
      ];
      break;
    }
    default:
      throw new HttpError(400, "Unknown report.");
  }
  return csvResponse(rows, `relay-platform-${type}-${months}m.csv`);
});
