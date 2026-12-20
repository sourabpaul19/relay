import Dashboard from "@/components/Dashboard";
import { requirePage } from "@/lib/auth";
import { dashboard, RANGES, type RangeDays } from "@/lib/analytics";

export const metadata = { title: "Dashboard" };

export default async function Page({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const s = await requirePage();
  const requested = Number((await searchParams).days);
  const days = (RANGES as readonly number[]).includes(requested) ? (requested as RangeDays) : 30;
  const data = await dashboard(s.workspace, days);
  return <Dashboard data={data} workspace={s.workspace.name} firstName={s.user.name.split(" ")[0]} />;
}
