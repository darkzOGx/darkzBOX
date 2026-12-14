import {
  getSenderCampaigns,
  getSenderConfig,
  getSenderLeadGroups,
  getSenderTemplates,
} from "@/actions/sender";
import { Sender } from "./Sender";

export const dynamic = "force-dynamic";

export default async function SenderPage() {
  const [campaigns, templates, groups, config] = await Promise.all([
    getSenderCampaigns(),
    getSenderTemplates(),
    getSenderLeadGroups(),
    getSenderConfig(),
  ]);
  return (
    <Sender
      campaigns={campaigns}
      templates={templates}
      groups={groups}
      configured={!!config?.hasPassword}
      workerEnabled={process.env.WORKERS_ENABLED === "true"}
      limitReached={!!config?.limitReached}
    />
  );
}
