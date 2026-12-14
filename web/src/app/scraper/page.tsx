import { prisma } from "@/lib/prisma";
import ScraperInterface from "./client";

export const dynamic = "force-dynamic";

export default async function ScraperPage() {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) return <div className="page">Initialize a workspace before discovering profiles.</div>;
  const campaigns = await prisma.campaign.findMany({
    where: { workspaceId: workspace.id, status: "DRAFT" },
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="page min-w-0 space-y-6">
      <header className="page-head">
        <div>
          <h1>Social discovery</h1>
          <p>Review Instagram and TikTok profiles before adding leads to a draft campaign.</p>
        </div>
      </header>
      <ScraperInterface campaigns={campaigns} hasFirecrawlKey={!!process.env.FIRECRAWL_API_KEY?.trim()} />
    </div>
  );
}
