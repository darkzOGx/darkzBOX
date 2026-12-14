import { getReport, type ReportParams } from "@/lib/report";
import { Dashboard } from "@/components/Dashboard";

export default async function Analytics({ searchParams }: { searchParams: ReportParams }) {
  return <Dashboard analytics report={await getReport(searchParams, true)} />;
}
