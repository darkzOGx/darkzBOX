import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { EditCampaignForm } from "@/components/EditCampaignForm";

export default async function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      status: true,
      schedule: true,
      steps: {
        orderBy: { order: "asc" },
        include: { variants: { orderBy: { name: "asc" } } },
      },
      _count: { select: { leads: true } },
      leads: {
        orderBy: { id: "asc" },
        take: 20,
        select: { email: true, firstName: true, lastName: true, companyName: true },
      },
    },
  });
  if (!campaign) notFound();
  return <EditCampaignForm campaign={campaign} />;
}
