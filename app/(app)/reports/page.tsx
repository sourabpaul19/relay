import type { Metadata } from "next";
import Reports from "@/components/Reports";
import { requirePage } from "@/lib/auth";
import { buildReport, resolveRange } from "@/lib/reports";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { workspace } = await requirePage();
  const sp = await searchParams;
  const range = resolveRange((k) => sp[k], workspace.timezone);
  const data = await buildReport(workspace, range);
  return <Reports data={data} workspace={workspace.name} />;
}
