import Link from "next/link";
import { Plus } from "lucide-react";
import { getCampaigns } from "@/actions";
import { CampaignsTable } from "@/components/CampaignsTable";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  const campaigns = await getCampaigns();
  return (
    <div className="page space-y-6">
      <header className="page-head">
        <div>
          <h1>Campaigns</h1>
          <p>Manage sequences and track how leads respond.</p>
        </div>
        <Link href="/campaigns/new" className="btn primary">
          <Plus size={16} /> New campaign
        </Link>
      </header>
      <CampaignsTable campaigns={campaigns} />
    </div>
  );
}
