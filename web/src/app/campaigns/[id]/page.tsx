import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { CampaignDetailsClient } from "@/components/CampaignDetailsClient";
import { readSchedule, summarizeCampaign } from "../model";

export default async function CampaignDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      status: true,
      schedule: true,
      pauseReason: true,
      createdAt: true,
      workspace: { select: { _count: { select: { emailAccounts: { where: { disconnectedAt: null } } } } } },
      steps: {
        orderBy: { order: "asc" },
        include: { variants: { orderBy: { name: "asc" } } },
      },
      _count: { select: { leads: true } },
      logs: {
        select: {
          type: true,
          leadId: true,
          variantId: true,
          sentAt: true,
          lead: { select: { email: true } },
        },
      },
    },
  });
  if (!campaign) notFound();

  const remaining = await prisma.lead.count({
    where: {
      campaignId: id,
      OR: [{ status: "PENDING" }, { status: "CONTACTED", currentStep: { lt: campaign.steps.length } }],
    },
  });
  const byVariant = new Map<string, typeof campaign.logs>();
  for (const log of campaign.logs) {
    if (!log.variantId) continue;
    if (!byVariant.has(log.variantId)) byVariant.set(log.variantId, []);
    byVariant.get(log.variantId)!.push(log);
  }
  const schedule = readSchedule(campaign.schedule);
  const legacy =
    !campaign.schedule ||
    typeof campaign.schedule !== "object" ||
    !("days" in campaign.schedule) ||
    !Array.isArray(campaign.schedule.days) ||
    campaign.schedule.days.some((d) => typeof d !== "number");

  return (
    <CampaignDetailsClient
      campaign={{
        id,
        name: campaign.name,
        status: campaign.status,
        pauseReason: campaign.pauseReason,
        created: campaign.createdAt.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
        schedule: legacy ? null : schedule,
        accounts: campaign.workspace._count.emailAccounts,
        leads: campaign._count.leads,
        remaining,
        stats: summarizeCampaign(campaign.logs),
        held: campaign.logs
          .filter(
            (log) =>
              log.type === "FAILED" ||
              (log.type === "PENDING" && log.sentAt.getTime() < Date.now() - 300_000),
          )
          .map((log) => log.lead?.email ?? "Deleted lead"),
        steps: campaign.steps.map((step) => ({
          ...step,
          variants: step.variants.map((v) => ({ ...v, stats: summarizeCampaign(byVariant.get(v.id) ?? []) })),
        })),
      }}
    />
  );
}
