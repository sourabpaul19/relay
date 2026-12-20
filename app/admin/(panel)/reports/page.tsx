import PlatformReports from "@/components/PlatformReports";
import { requireAdminPage } from "@/lib/auth";
import { buildPlatformReport, parseMonths } from "@/lib/platformReports";

export const metadata = { title: "Platform reports" };

export default async function Page({ searchParams }: { searchParams: Promise<{ months?: string }> }) {
  await requireAdminPage();
  const months = parseMonths((await searchParams).months);
  const report = await buildPlatformReport(months);
  return <PlatformReports months={months} report={report} />;
}
