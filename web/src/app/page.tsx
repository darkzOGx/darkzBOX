import { getReport, type ReportParams } from "@/lib/report";
import { Dashboard } from "@/components/Dashboard";

export default async function Home({ searchParams }: { searchParams: ReportParams }) {
  return <Dashboard report={await getReport(searchParams)} />;
}
