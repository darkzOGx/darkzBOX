import { getUnassignedLeads } from "@/actions/leads";
import { LeadsPageClient } from "@/components/LeadsPageClient";
import { prisma } from "@/lib/prisma";
import { pageSize } from "./query";

export const dynamic = "force-dynamic";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  const [results, campaigns] = await Promise.all([
    getUnassignedLeads(
      parseInt(value("page"), 10) || 1,
      pageSize,
      value("q"),
      value("campaign"),
      value("status"),
    ),
    workspace
      ? prisma.campaign.findMany({
          where: { workspaceId: workspace.id },
          select: { id: true, name: true, status: true },
          orderBy: { name: "asc" },
        })
      : [],
  ]);
  return <LeadsPageClient results={results} campaigns={campaigns} />;
}
