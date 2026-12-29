import Link from "next/link";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { loadPlans, planIn } from "@/lib/planStore";
import { PAGE_SIZE, pageOf } from "@/lib/admin";
import { ago, displayStatus, fmtDate, inr, STATUS_LABEL, STATUS_TONE } from "@/lib/adminFormat";
import { Filters } from "@/components/admin/ui";
import Pager, { LinkTabs } from "@/components/admin/Pager";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Accounts · Admin" };

type SP = { q?: string; status?: string; plan?: string; sort?: string; page?: string };

const SORTS: Record<string, Prisma.AccountOrderByWithRelationInput[]> = {
  newest: [{ createdAt: "desc" }],
  oldest: [{ createdAt: "asc" }],
  name: [{ name: "asc" }],
  renewal: [{ currentPeriodEnd: { sort: "asc", nulls: "last" } }, { trialEndsAt: { sort: "asc", nulls: "last" } }],
  seen: [{ owner: { lastLoginAt: { sort: "desc", nulls: "last" } } }],
};

function statusWhere(status: string, now: Date): Prisma.AccountWhereInput {
  if (status === "trialing") return { status: "trialing", OR: [{ trialEndsAt: null }, { trialEndsAt: { gte: now } }] };
  if (status === "trial_ended") return { status: "trialing", trialEndsAt: { lt: now } };
  if (status) return { status };
  return {};
}

export default async function Accounts({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const params = { q: sp.q?.trim().slice(0, 100) || undefined, status: sp.status || undefined, plan: sp.plan || undefined, sort: sp.sort || undefined };
  const page = pageOf(sp.page);
  const now = new Date();
  const q = params.q ?? "";
  const search: Prisma.AccountWhereInput = q
    ? {
        OR: [
          { id: q },
          { name: { contains: q, mode: "insensitive" } },
          { owner: { email: { contains: q, mode: "insensitive" } } },
          { owner: { name: { contains: q, mode: "insensitive" } } },
          { workspaces: { some: { memberships: { some: { user: { email: { contains: q, mode: "insensitive" } } } } } } },
          { workspaces: { some: { OR: [{ name: { contains: q, mode: "insensitive" } }, { waDisplayNumber: { contains: q } }] } } },
        ],
      }
    : {};
  const plans = await loadPlans();
  const planWhere: Prisma.AccountWhereInput = plans.some((p) => p.id === params.plan) ? { plan: params.plan } : {};
  const where: Prisma.AccountWhereInput = { AND: [search, planWhere, statusWhere(params.status ?? "", now)] };
  const base = { AND: [search, planWhere] };

  const [total, accounts, tabCounts, trialEnded] = await Promise.all([
    prisma.account.count({ where }),
    prisma.account.findMany({
      where,
      orderBy: SORTS[params.sort ?? "newest"] ?? SORTS.newest,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        owner: { select: { name: true, email: true, lastLoginAt: true } },
        workspaces: { select: { waPhoneNumberId: true, _count: { select: { memberships: true } } } },
        payments: { where: { status: "captured", mode: "live" }, select: { amount: true } },
      },
    }),
    prisma.account.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.account.count({ where: { AND: [base, statusWhere("trial_ended", now)] } }),
  ]);
  const n = (s: string) => tabCounts.find((t) => t.status === s)?._count._all ?? 0;
  const all = tabCounts.reduce((a, t) => a + t._count._all, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Accounts</h1>
          <p className="muted">Every business that signed up. Open one to change its plan, trial, status or team logins.</p>
        </div>
        <span className="spacer" />
        <a className="btn" href="/api/admin/reports/export?type=accounts&months=12">{Icon.download} Export CSV</a>
      </div>

      <LinkTabs
        base="/admin/accounts"
        params={params}
        name="status"
        tabs={[
          { value: "", label: "All", count: all },
          { value: "trialing", label: "On trial", count: n("trialing") - trialEnded },
          { value: "trial_ended", label: "Trial ended", count: trialEnded },
          { value: "active", label: "Active", count: n("active") },
          { value: "past_due", label: "Payment failed", count: n("past_due") },
          { value: "suspended", label: "Suspended", count: n("suspended") },
          { value: "cancelled", label: "Cancelled", count: n("cancelled") },
        ]}
      />

      <Filters
        search="Search name, email, workspace or WhatsApp number"
        selects={[
          { name: "plan", label: "Plan", options: [["", "All plans"], ...plans.map((p) => [p.id, p.name] as [string, string])] },
          {
            name: "sort",
            label: "Sort",
            options: [["", "Newest first"], ["oldest", "Oldest first"], ["name", "Name A–Z"], ["renewal", "Renewal or trial end"], ["seen", "Recently active"]],
          },
        ]}
      />

      <div className="table-wrap">
        <table className="table adm-table">
          <thead>
            <tr>
              <th>Account</th>
              <th>Plan</th>
              <th>Status</th>
              <th>Renews / trial ends</th>
              <th className="r">WhatsApp</th>
              <th className="r">Team</th>
              <th className="r">Lifetime revenue</th>
              <th>Owner last active</th>
              <th>Signed up</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => {
              const st = displayStatus(a);
              const plan = planIn(plans, a.plan);
              const ends = a.status === "trialing" ? a.trialEndsAt : a.currentPeriodEnd;
              const conn = a.workspaces.filter((w) => w.waPhoneNumberId).length;
              return (
                <tr key={a.id} className="adm-row">
                  <td>
                    <Link className="adm-rowlink" href={`/admin/accounts/${a.id}`}>{a.name}</Link>
                    <div className="faint small">{a.owner.name} · {a.owner.email}</div>
                  </td>
                  <td>
                    {plan.name}
                    <div className="faint small">{plan.price ? `${inr(plan.price)}/mo` : "Free"}</div>
                  </td>
                  <td>
                    <span className={`badge ${STATUS_TONE[st] ?? ""}`}>{STATUS_LABEL[st] ?? st}</span>
                    {a.cancelAtPeriodEnd && <div className="faint small">cancels at period end</div>}
                  </td>
                  <td>
                    {fmtDate(ends)}
                    {ends && <div className="faint small">{ago(ends)}</div>}
                  </td>
                  <td className="r">{conn} of {a.workspaces.length}</td>
                  <td className="r">{a.workspaces.reduce((s, w) => s + w._count.memberships, 0)}</td>
                  <td className="r">{inr(a.payments.reduce((s, p) => s + p.amount, 0) / 100)}</td>
                  <td>{ago(a.owner.lastLoginAt)}</td>
                  <td>{fmtDate(a.createdAt)}</td>
                </tr>
              );
            })}
            {!accounts.length && (
              <tr>
                <td colSpan={9} className="empty">No accounts match these filters.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager base="/admin/accounts" params={params} page={page} size={PAGE_SIZE} total={total} />
    </div>
  );
}
