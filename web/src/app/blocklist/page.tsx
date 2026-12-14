import { getBlockedEmails } from "@/actions/blocklist";
import { LeadsPageClient } from "@/components/LeadsPageClient";
import { pageSize } from "@/app/leads/query";

export const dynamic = "force-dynamic";

export default async function BlocklistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { page, q } = await searchParams;
  const results = await getBlockedEmails(
    typeof page === "string" ? parseInt(page, 10) || 1 : 1,
    pageSize,
    typeof q === "string" ? q : "",
  );
  return <LeadsPageClient results={results} />;
}
