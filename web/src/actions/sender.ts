"use server";

import { validEmail } from "@/components/lead-csv";
import { replyText } from "@/components/reply-text";
import { prisma } from "@/lib/prisma";
import { createSmtpTransport, validateSmtpConnection } from "@/lib/sender-smtp";
import { excludedEmails } from "@/lib/suppression";

async function workspaceId() {
  const workspace = await prisma.workspace.findFirstOrThrow({ select: { id: true } });
  return workspace.id;
}

type Settings = {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  fromName?: string;
  fromEmail: string;
  useTls: boolean;
  dailyLimit: number;
  delayBetween: number;
};

export async function getSenderConfig() {
  const config = await prisma.senderConfig.findUnique({ where: { workspaceId: await workspaceId() } });
  if (!config) return null;
  const { smtpHost, smtpPort, smtpUser, smtpPass, fromName, fromEmail, useTls, dailyLimit, delayBetween } =
    config;
  const limitReached =
    config.attemptedToday >= dailyLimit &&
    config.lastAttemptAt?.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
  return {
    smtpHost,
    smtpPort,
    smtpUser,
    hasPassword: Boolean(smtpPass),
    fromName,
    fromEmail,
    useTls,
    dailyLimit,
    delayBetween,
    limitReached,
  };
}

async function readSettings(data: Settings) {
  if (process.env.DARKZBOX_DEMO === "1") throw new Error("SMTP setup is disabled in demo.");
  const id = await workspaceId();
  const { smtpPort, useTls, dailyLimit, delayBetween } = data;
  const smtpHost = data.smtpHost.trim();
  const smtpUser = data.smtpUser.trim();
  const fromEmail = data.fromEmail.trim();
  const fromName = data.fromName?.trim() || null;
  if (
    !validEmail(fromEmail) ||
    (fromName && /[\r\n]/.test(fromName)) ||
    typeof useTls !== "boolean" ||
    typeof data.smtpPass !== "string" ||
    !Number.isInteger(dailyLimit) ||
    dailyLimit < 1 ||
    dailyLimit > 2147483647 ||
    !Number.isInteger(delayBetween) ||
    delayBetween < 0 ||
    delayBetween > 2147483647
  )
    throw new Error("Check the sender address and limits.");

  let smtpPass = data.smtpPass;
  if (!smtpPass) {
    const saved = await prisma.senderConfig.findUnique({ where: { workspaceId: id } });
    if (
      !saved ||
      saved.smtpUser !== smtpUser ||
      saved.smtpHost !== smtpHost ||
      saved.smtpPort !== smtpPort ||
      saved.useTls !== useTls
    ) {
      throw new Error("Enter the SMTP password for the new connection.");
    }
    smtpPass = saved.smtpPass;
  }
  const settings = {
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    fromName,
    fromEmail,
    useTls,
    dailyLimit,
    delayBetween,
  };
  validateSmtpConnection(settings);
  return { id, settings };
}

export async function testSenderConfig(data: Settings) {
  const { settings } = await readSettings(data);
  const transport = createSmtpTransport(settings);
  try {
    await transport.verify();
    return { success: true };
  } catch {
    return { success: false };
  } finally {
    transport.close();
  }
}

export async function saveSenderConfig(data: Settings) {
  const { id, settings } = await readSettings(data);
  return prisma.senderConfig.upsert({
    select: { id: true },
    where: { workspaceId: id },
    update: settings,
    create: { workspaceId: id, ...settings },
  });
}

type Template = { name: string; subject: string; body: string };

function readTemplate({ name, subject, body }: Template) {
  if (!name.trim() || !subject.trim() || /[\r\n]/.test(subject) || !replyText(body))
    throw new Error("Enter a name, subject and message.");
  return { name: name.trim(), subject: subject.trim(), body };
}

export async function getSenderTemplates() {
  return prisma.senderTemplate.findMany({
    where: { workspaceId: await workspaceId() },
    orderBy: { createdAt: "desc" },
  });
}

export async function createSenderTemplate(data: Template) {
  return prisma.senderTemplate.create({ data: { workspaceId: await workspaceId(), ...readTemplate(data) } });
}

export async function updateSenderTemplate(id: string, data: Template) {
  return prisma.senderTemplate.update({
    where: { id, workspaceId: await workspaceId() },
    data: readTemplate(data),
  });
}

export async function deleteSenderTemplate(id: string) {
  return prisma.senderTemplate.delete({ where: { id, workspaceId: await workspaceId() } });
}

export async function getSenderLeadGroups() {
  return prisma.senderLeadGroup.findMany({
    where: { workspaceId: await workspaceId() },
    include: { _count: { select: { leads: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export async function createSenderLeadGroup(name: string) {
  if (!name.trim()) throw new Error("Enter a group name.");
  return prisma.senderLeadGroup.create({ data: { workspaceId: await workspaceId(), name: name.trim() } });
}

export async function deleteSenderLeadGroup(id: string) {
  return prisma.senderLeadGroup.delete({ where: { id, workspaceId: await workspaceId() } });
}

export async function getSenderLeadGroupLeads(groupId: string, page = 1, limit = 50) {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error("Invalid page.");
  const where = { groupId, group: { workspaceId: await workspaceId() } };
  const [leads, total] = await Promise.all([
    prisma.senderLead.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    prisma.senderLead.count({ where }),
  ]);
  return { leads, total, totalPages: Math.ceil(total / limit) };
}

export async function addLeadsToGroup(
  groupId: string,
  leads: { email: string; firstName?: string; lastName?: string; company?: string }[],
) {
  const id = await workspaceId();
  await prisma.senderLeadGroup.findUniqueOrThrow({ where: { id: groupId, workspaceId: id } });
  const rows = leads.map(({ email, firstName, lastName, company }) => ({
    groupId,
    email: email.trim().toLowerCase(),
    firstName,
    lastName,
    company,
  }));
  const excluded = await excludedEmails(
    prisma,
    id,
    rows.map((r) => r.email),
  );
  const { count } = await prisma.senderLead.createMany({
    data: rows.filter((r) => validEmail(r.email) && !excluded.has(r.email)),
    skipDuplicates: true,
  });
  return { added: count, skipped: leads.length - count };
}

export async function removeSenderLead(id: string) {
  return prisma.senderLead.delete({ where: { id, group: { workspaceId: await workspaceId() } } });
}

export async function getSenderCampaigns() {
  const campaigns = await prisma.senderCampaign.findMany({
    where: { workspaceId: await workspaceId() },
    select: {
      id: true,
      name: true,
      status: true,
      totalLeads: true,
      sentCount: true,
      failedCount: true,
      skippedCount: true,
      template: { select: { name: true } },
      leadGroup: { select: { name: true } },
      _count: { select: { logs: { where: { status: "IN_FLIGHT" } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  return campaigns.map(({ _count, ...campaign }) => ({ ...campaign, inFlight: _count.logs > 0 }));
}

export async function createSenderCampaign({
  name,
  templateId,
  leadGroupId,
}: {
  name: string;
  templateId: string;
  leadGroupId: string;
}) {
  const id = await workspaceId();
  if (!name.trim()) throw new Error("Enter a campaign name.");
  await prisma.senderTemplate.findUniqueOrThrow({ where: { id: templateId, workspaceId: id } });
  const totalLeads = await prisma.senderLead.count({
    where: { groupId: leadGroupId, group: { workspaceId: id } },
  });
  if (!totalLeads) throw new Error("Choose a group with recipients.");
  return prisma.senderCampaign.create({
    data: { workspaceId: id, name: name.trim(), templateId, leadGroupId, totalLeads },
  });
}

export async function startSenderCampaign(id: string) {
  if (process.env.DARKZBOX_DEMO === "1" || process.env.WORKERS_ENABLED !== "true")
    throw new Error("Sender is disabled.");
  const workspace = await workspaceId();
  return prisma.$transaction(async (tx) => {
    const config = await tx.senderConfig.findUniqueOrThrow({ where: { workspaceId: workspace } });
    validateSmtpConnection(config);
    if (!validEmail(config.fromEmail) || config.dailyLimit < 1 || config.delayBetween < 0)
      throw new Error("Check Sender SMTP settings.");

    // Claim the state transition before freezing recipients. A concurrent Start must not add a second batch.
    const campaign = await tx.senderCampaign.update({
      where: { id, workspaceId: workspace, status: { in: ["PENDING", "PAUSED"] } },
      data: { status: "RUNNING", lastError: null },
      include: { template: true, leadGroup: { select: { workspaceId: true } } },
    });
    if (campaign.template.workspaceId !== workspace || campaign.leadGroup.workspaceId !== workspace)
      throw new Error("Check the template and group.");
    if (campaign.startedAt) {
      if (!campaign.subjectSnapshot || !campaign.bodySnapshot)
        throw new Error("Check legacy delivery history.");
      return { success: true };
    }
    if (await tx.senderLog.count({ where: { campaignId: id } }))
      throw new Error("Check legacy delivery history.");
    const leads = await tx.senderLead.findMany({
      where: { groupId: campaign.leadGroupId },
      select: { email: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const emails = [...new Map(leads.map(({ email }) => [email.trim().toLowerCase(), email])).values()];
    if (!emails.length) throw new Error("The lead group is empty.");
    const { subject, body } = readTemplate(campaign.template);
    await tx.senderLog.createMany({
      data: emails.map((email) => ({ campaignId: id, email, status: "PENDING" })),
    });
    await tx.senderCampaign.update({
      where: { id },
      data: {
        startedAt: new Date(),
        totalLeads: emails.length,
        subjectSnapshot: subject,
        bodySnapshot: body,
      },
    });
    return { success: true };
  });
}

export async function pauseSenderCampaign(id: string) {
  await prisma.senderCampaign.update({
    where: { id, workspaceId: await workspaceId(), status: "RUNNING" },
    data: { status: "PAUSED" },
  });
  return { success: true };
}

export async function deleteSenderCampaign(id: string) {
  return prisma.senderCampaign.delete({
    where: {
      id,
      workspaceId: await workspaceId(),
      status: { not: "RUNNING" },
      logs: { none: { status: "IN_FLIGHT" } },
    },
    select: { id: true },
  });
}

export async function getSenderCampaignStatus(id: string) {
  return prisma.senderCampaign.findUnique({
    where: { id, workspaceId: await workspaceId() },
    select: {
      status: true,
      totalLeads: true,
      sentCount: true,
      failedCount: true,
      skippedCount: true,
      lastError: true,
      subjectSnapshot: true,
      template: { select: { subject: true } },
      logs: {
        where: { status: { not: "PENDING" } },
        orderBy: [{ sentAt: "desc" }, { id: "desc" }],
        take: 100,
      },
    },
  });
}
