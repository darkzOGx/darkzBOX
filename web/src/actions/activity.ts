"use server";

import { prisma } from "@/lib/prisma";

export async function getActivityLogs(offset = 0) {
  const events = await prisma.emailLog.findMany({
    where: { type: { in: ["SENT", "REPLIED", "OPENED", "CLICKED", "BOUNCED", "AI_REPLY", "FAILED"] } },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: 25,
    skip: Math.max(0, Math.floor(offset)),
    select: {
      id: true,
      sentAt: true,
      type: true,
      subject: true,
      campaign: { select: { id: true, name: true } },
      lead: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  });
  return events.map(({ id, sentAt, type, lead, campaign, subject }) => ({
    id,
    type,
    time: sentAt.toISOString(),
    age: Math.max(0, Math.floor((Date.now() - sentAt.getTime()) / 60000)),
    name: [lead?.firstName, lead?.lastName].filter(Boolean).join(" ") || lead?.email || "Contact",
    target: campaign?.name || subject || "Mailbox",
    href:
      type === "REPLIED" && lead ? "/unibox?lead=" + lead.id : campaign ? "/campaigns/" + campaign.id : "/unibox",
  }));
}
