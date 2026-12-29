import Link from "next/link";
import type { Prisma } from "@/lib/generated/prisma/client";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { loadPlans, planIn } from "@/lib/planStore";
import { PAGE_SIZE, pageOf } from "@/lib/admin";
import { fmtDateTime, inr, PAYMENT_TONE } from "@/lib/adminFormat";
import { Filters } from "@/components/admin/ui";
import Pager, { LinkTabs } from "@/components/admin/Pager";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Payments · Admin" };
const DAY = 86400_000;
const RANGES: Record<string, number> = { "30": 30, "90": 90, "365": 365 };

export default async function Payments({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; range?: string; plan?: string; mode?: string; page?: string }> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const plans = await loadPlans();
  const params = { q: sp.q?.trim().slice(0, 100) || undefined, status: sp.status || undefined, range: sp.range || undefined, plan: sp.plan || undefined, mode: sp.mode === "test" ? "test" : undefined };
  const page = pageOf(sp.page);
  const q = params.q ?? "";
  const days = RANGES[params.range ?? ""];
  const base: Prisma.PaymentWhereInput = {
    mode: params.mode ?? "live",
    ...(days ? { createdAt: { gte: new Date(Date.now() - days * DAY) } } : {}),
    ...(plans.some((p) => p.id === params.plan) ? { plan: params.plan } : {}),
    ...(q
      ? { OR: [{ razorpayPaymentId: { contains: q } }, { account: { name: { contains: q, mode: "insensitive" } } }, { account: { owner: { email: { contains: q, mode: "insensitive" } } } }] }
      : {}),
  };
  const where: Prisma.PaymentWhereInput = { ...base, ...(params.status ? { status: params.status } : {}) };
  const [total, rows, byStatus] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { account: { select: { id: true, name: true, owner: { select: { email: true } } } } },
    }),
    prisma.payment.groupBy({ by: ["status"], where: base, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  const s = (k: string) => byStatus.find((b) => b.status === k);
  const captured = (s("captured")?._sum.amount ?? 0) / 100;
  const capturedN = s("captured")?._count._all ?? 0;
  const failedN = s("failed")?._count._all ?? 0;
  const refunded = (s("refunded")?._sum.amount ?? 0) / 100;
  const all = byStatus.reduce((a, b) => a + b._count._all, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Payments</h1>
          <p className="muted">Every Razorpay payment across all accounts. Manual grants (bank transfers) appear in each account&apos;s activity instead.</p>
        </div>
        <span className="spacer" />
        <a className="btn" href="/api/admin/reports/export?type=payments&months=12">{Icon.download} Export last 12 months</a>
      </div>
      <div className="tiles">
        <div className="card tile"><div className="tile-label">Collected</div><div className="tile-value">{inr(captured)}</div><div className="tile-delta">{capturedN} successful payment{capturedN === 1 ? "" : "s"}</div></div>
        <div className="card tile"><div className="tile-label">Average payment</div><div className="tile-value">{inr(capturedN ? captured / capturedN : 0)}</div><div className="tile-delta">per successful payment</div></div>
        <div className="card tile"><div className="tile-label">Failed</div><div className="tile-value">{failedN}</div><div className="tile-delta">{all ? Math.round((failedN / all) * 100) : 0}% of attempts</div></div>
        <div className="card tile"><div className="tile-label">Refunded</div><div className="tile-value">{inr(refunded)}</div><div className="tile-delta">{s("refunded")?._count._all ?? 0} refund{(s("refunded")?._count._all ?? 0) === 1 ? "" : "s"}</div></div>
      </div>
      <LinkTabs
        base="/admin/payments"
        params={params}
        name="status"
        tabs={[
          { value: "", label: "All", count: all },
          { value: "captured", label: "Successful", count: capturedN },
          { value: "failed", label: "Failed", count: failedN },
          { value: "refunded", label: "Refunded", count: s("refunded")?._count._all ?? 0 },
        ]}
      />
      <Filters
        search="Search account, owner email or payment ID"
        selects={[
          { name: "mode", label: "Mode", options: [["", "Live payments"], ["test", "Test payments"]] },
          { name: "range", label: "Period", options: [["", "All time"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"]] },
          { name: "plan", label: "Plan", options: [["", "All plans"], ...plans.filter((p) => p.price > 0).map((p) => [p.id, p.name] as [string, string])] },
        ]}
      />
      <div className="table-wrap">
        <table className="table adm-table">
          <thead><tr><th>Date</th><th>Account</th><th>Plan</th><th>Status</th><th className="r">Amount</th><th>Razorpay payment ID</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>{fmtDateTime(p.createdAt)}</td>
                <td><Link href={`/admin/accounts/${p.account.id}`}>{p.account.name}</Link><div className="faint small">{p.account.owner.email}</div></td>
                <td>{p.plan ? planIn(plans, p.plan).name : "–"}</td>
                <td><span className={`badge ${PAYMENT_TONE[p.status] ?? ""}`}>{p.status}</span>{p.mode === "test" && <span className="badge amber" style={{ marginLeft: 6 }}>test</span>}</td>
                <td className="r"><b>{inr(p.amount / 100)}</b></td>
                <td><code className="small">{p.razorpayPaymentId}</code></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="empty">No payments match. They appear here as customers pay through Razorpay.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager base="/admin/payments" params={params} page={page} size={PAGE_SIZE} total={total} />
    </div>
  );
}
