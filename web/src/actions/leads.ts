"use server";

import { excludedEmails } from "@/lib/suppression";
import { prisma } from "@/lib/prisma";
import { demo } from "@/lib/demo";
import { leadWhere } from "@/app/leads/query";
import { validEmail, type LeadEntry } from "@/components/lead-csv";

export async function getUnassignedLeads(page = 1, limit = 50, search = "", campaign = "", status = "") {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) return { leads: [], total: 0, totalPages: 0, page: 1 };
  const where = leadWhere(workspace.id, search, campaign, status);
  const total = await prisma.lead.count({ where });
  const totalPages = Math.ceil(total / limit);
  const current = Math.min(Math.max(1, page), totalPages || 1);
  const leads = await prisma.lead.findMany({
    where,
    take: limit,
    skip: (current - 1) * limit,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      firstName: true,
      lastName: true,
      companyName: true,
      email: true,
      campaignId: true,
      status: true,
      campaign: { select: { id: true, name: true } },
      _count: { select: { logs: { where: { type: "REPLIED" } } } },
    },
  });
  return { leads, total, totalPages, page: current };
}

/** An import can populate a draft, but cannot queue a message. */
export async function importLeads(entries: LeadEntry[], campaignId: string) {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) return { error: "Set up a workspace before adding leads." };
  const emails = entries.map((entry) => entry.email.trim().toLowerCase());
  if (!entries.length || !emails.every(validEmail))
    return { error: "Check the email addresses and try again." };
  const workspaceId = workspace.id;
  return prisma.$transaction(async (db) => {
    let target = await db.campaign.findFirst({
      where: {
        workspaceId,
        status: "DRAFT",
        ...(campaignId ? { id: campaignId } : { name: "General Leads" }),
      },
      select: { id: true, name: true },
    });
    if (campaignId && !target)
      return { error: "Select a draft campaign. The previous choice is no longer available." };

    const skip = await excludedEmails(db, workspaceId, emails, target?.id);
    const accepted = entries
      .map((entry, index) => ({
        email: emails[index],
        firstName: entry.firstName?.trim() || null,
        lastName: entry.lastName?.trim() || null,
        companyName: entry.companyName?.trim() || null,
      }))
      .filter((entry) => !skip.has(entry.email));
    if (!accepted.length)
      return {
        error: "No leads added. These addresses are already in the draft, blocked, unsubscribed or bounced.",
      };
    target ??= await db.campaign.create({
      data: { name: "General Leads", workspaceId, status: "DRAFT" },
      select: { id: true, name: true },
    });
    const destination = target.id;
    const { count } = await db.lead.createMany({
      data: accepted.map((entry) => ({ ...entry, campaignId: destination })),
      skipDuplicates: true,
    });
    return { added: count, skipped: entries.length - count, campaign: target.name };
  });
}

export async function addLeadsToCampaign(campaignId: string, leadIds: string[]) {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace || !leadIds.length) return { success: false, error: "Select at least one lead." };
  const result = await prisma.$transaction(
    async (db) => {
      const campaign = await db.campaign.findFirst({
        where: { id: campaignId, workspaceId: workspace.id },
        select: { status: true },
      });
      if (!campaign || campaign.status === "COMPLETED") return { error: "Choose an available campaign." };
      if (!demo && campaign.status === "ACTIVE" && process.env.WORKERS_ENABLED !== "true") {
        return { error: "Campaign workers are off. Pause the campaign before moving leads." };
      }
      const leads = await db.lead.findMany({
        where: {
          id: { in: leadIds },
          campaign: { workspaceId: workspace.id },
          campaignId: { not: campaignId },
          status: { notIn: ["UNSUBSCRIBED", "BOUNCED"] },
        },
        select: {
          email: true,
          logs: {
            where: { OR: [{ type: { in: ["PENDING", "FAILED", "REPLIED"] } }, { campaignId, type: "SENT" }] },
            select: { id: true },
            take: 1,
          },
        },
      });
      if (leads.some((lead) => lead.logs.length))
        return { error: "Remove leads with replies, unconfirmed sends or previous mail from this campaign." };
      if (leads.length !== leadIds.length)
        return { error: "Some leads are unavailable, unsubscribed, bounced or already in this campaign." };
      const emails = leads.map((lead) => lead.email.trim().toLowerCase());
      if (
        new Set(emails).size !== emails.length ||
        (await db.lead.count({
          where: { campaignId, email: { in: emails, mode: "insensitive" } },
        }))
      )
        return { error: "Each address can appear only once in the destination campaign." };
      if ((await excludedEmails(db, workspace.id, emails)).size) {
        return { error: "Remove blocked, bounced and unsubscribed addresses from your selection." };
      }
      await db.lead.updateMany({
        where: { id: { in: leadIds } },
        data: {
          campaignId,
          status: "PENDING",
          currentStep: 0,
          nextScheduledAt: campaign.status === "ACTIVE" && !demo ? new Date() : null,
          assignedAccountId: null,
        },
      });
      return { campaign };
    },
    { isolationLevel: "Serializable" },
  );

  if (!result.campaign) return { success: false, error: result.error };
  return { success: true };
}
