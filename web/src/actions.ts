"use server";

import { Prisma } from "@prisma/client";
import { validEmail } from "@/components/lead-csv";
import { excludedEmails } from "@/lib/suppression";
import { prisma } from "@/lib/prisma";
import { summarizeCampaign, sequenceError, readSchedule, scheduleError } from "@/app/campaigns/model";
import { sendManualReply } from "@/lib/send-reply";
import { verifyMailbox } from "@/lib/email-engine";
import { demo } from "@/lib/demo";

export async function deleteLead(id: string) {
  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUniqueOrThrow({ where: { id }, include: { campaign: true } });
    if (["UNSUBSCRIBED", "BOUNCED"].includes(lead.status)) {
      await tx.blockedEmail.createMany({
        data: [
          {
            email: lead.email.trim().toLowerCase(),
            workspaceId: lead.campaign.workspaceId,
            reason: lead.status,
          },
        ],
        skipDuplicates: true,
      });
    }
    await tx.lead.delete({ where: { id } });
  });
  return { success: true };
}

export async function updateLeadStatus(id: string, status: string) {
  if (!["REPLIED", "COMPLETED"].includes(status)) throw new Error("Invalid conversation status.");
  await prisma.lead.update({
    where: { id, status: { in: ["REPLIED", "COMPLETED"] } },
    data: { status },
  });
  return { success: true };
}

export async function getCampaigns() {
  const campaigns = await prisma.campaign.findMany({
    include: {
      _count: {
        select: { leads: true },
      },
      logs: {
        select: { type: true, leadId: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return campaigns.map((c) => {
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      leads: c._count.leads,
      created: c.createdAt.toLocaleDateString("en-US"),
      ...summarizeCampaign(c.logs),
    };
  });
}

export async function getUniboxThreads() {
  const logs = await prisma.emailLog.findMany({
    where: {
      type: "REPLIED",
      leadId: { not: null }, // Exclude logs without a lead
    },
    include: {
      emailAccount: { select: { workspaceId: true, disconnectedAt: true } },
      lead: {
        select: {
          firstName: true,
          lastName: true,
          status: true,
          email: true,
          lastReadAt: true,
          companyName: true,
          logs: { select: { type: true }, where: { type: { in: ["OPENED", "CLICKED"] } } },
        },
      },
    },
    orderBy: { sentAt: "desc" },
    distinct: ["leadId"],
  });

  const suppressed = logs.length
    ? await excludedEmails(
        prisma,
        logs[0].emailAccount.workspaceId,
        logs.flatMap((log) => (log.lead ? [log.lead.email] : [])),
      )
    : new Set<string>();
  return logs
    .filter((log) => log.lead && log.leadId)
    .map((log) => {
      const leadLogs = log.lead?.logs || [];
      const opens = leadLogs.filter((l) => l.type === "OPENED").length;
      const clicks = leadLogs.filter((l) => l.type === "CLICKED").length;

      // Determine read status
      const lastRead = log.lead?.lastReadAt ? new Date(log.lead.lastReadAt).getTime() : 0;
      const lastMsgTime = new Date(log.sentAt).getTime();
      const isRead = lastRead >= lastMsgTime;

      return {
        id: log.leadId!,
        firstName: log.lead?.firstName || "",
        lastName: log.lead?.lastName || "",
        leadName: log.lead
          ? `${log.lead.firstName || ""} ${log.lead.lastName || ""}`.trim() || log.lead.email
          : "Unknown",
        leadEmail: log.lead?.email || "",
        leadCompany: log.lead?.companyName || "Unknown Company",
        subject: log.subject || "No Subject",
        lastMessagePreview: log.bodySnippet?.slice(0, 200) || "New reply...",
        read: isRead,
        status: log.lead!.status,
        replyUnavailable: suppressed.has(log.lead!.email.toLowerCase())
          ? "This address cannot receive replies."
          : log.emailAccount.disconnectedAt
            ? "Reconnect this mailbox in Settings to reply."
            : null,
        sentAt: log.sentAt.toISOString(),
        stats: { opens, clicks },
      };
    });
}

export async function markLeadAsRead(leadId: string) {
  if (!leadId) {
    console.warn("[markLeadAsRead] Called with null/undefined leadId");
    return { success: false, error: "No leadId provided" };
  }
  try {
    await prisma.lead.update({
      where: { id: leadId },
      data: { lastReadAt: new Date() },
    });
    return { success: true };
  } catch (error) {
    console.error(`[markLeadAsRead] FAILED for leadId: ${leadId}`, error);
    return { success: false, error: String(error) };
  }
}

export async function markLeadAsUnread(leadId: string) {
  await prisma.lead.update({
    where: { id: leadId },
    data: { lastReadAt: null },
  });
  return { success: true };
}

export async function deleteEmailLog(logId: string) {
  if (!logId) {
    return { success: false, error: "No logId provided" };
  }
  try {
    await prisma.emailLog.delete({
      where: { id: logId, type: { in: ["SENT", "MANUAL_SENT", "AI_REPLY", "REPLIED"] } },
    });
    return { success: true };
  } catch (error) {
    console.error("[deleteEmailLog] Error:", error);
    return { success: false, error: String(error) };
  }
}

export async function deleteTemplate(id: string) {
  await prisma.template.delete({ where: { id } });
  return { success: true };
}

export async function getEmailAccounts() {
  return await prisma.emailAccount.findMany({
    where: { disconnectedAt: null },
    orderBy: { email: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      provider: true,
      dailyLimit: true,
    },
  });
}

export async function addEmailAccount(data: FormData) {
  if (demo) return { error: "Account setup is disabled in the demo." };
  const read = (name: string) => String(data.get(name) ?? "");
  const email = read("email").trim().toLowerCase();
  const mailbox = {
    email,
    name: read("name").trim(),
    provider: read("provider") || "SMTP",
    smtpHost: read("smtpHost").trim(),
    smtpPort: Number(read("smtpPort")),
    smtpUser: read("smtpUser").trim(),
    smtpPass: read("smtpPass"),
    imapHost: read("imapHost").trim(),
    imapPort: Number(read("imapPort")),
    imapUser: read("imapUser").trim(),
    imapPass: read("imapPass"),
  };
  if (
    !validEmail(email) ||
    !mailbox.imapUser ||
    !mailbox.imapPass ||
    !mailbox.imapHost ||
    !Number.isInteger(mailbox.imapPort) ||
    mailbox.imapPort < 1 ||
    mailbox.imapPort > 65535
  )
    return { error: "Check the email and incoming server settings." };
  const workspace = await prisma.workspace.findFirstOrThrow({ select: { id: true } });
  const workspaceId = workspace.id;
  const existing = await prisma.emailAccount.findUnique({
    where: { workspaceId_email: { workspaceId, email } },
    select: { id: true, disconnectedAt: true },
  });
  if (existing && !existing.disconnectedAt) return { error: "This mailbox is already connected." };
  try {
    await verifyMailbox(mailbox);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Check mailbox settings." };
  }
  if (existing) {
    await prisma.emailAccount.update({
      where: { id: existing.id, disconnectedAt: { not: null } },
      data: { ...mailbox, disconnectedAt: null, imapCursor: Prisma.DbNull },
      select: { id: true },
    });
  } else {
    await prisma.emailAccount.create({ data: { ...mailbox, workspaceId }, select: { id: true } });
  }
  return { success: true };
}

export async function disconnectEmailAccount(id: string) {
  if (demo) throw new Error("Mailbox changes are disabled in the demo.");
  await prisma.emailAccount.update({
    where: { id },
    data: {
      disconnectedAt: new Date(),
      smtpPass: "",
      imapPass: null,
      accessToken: null,
      refreshToken: null,
      idToken: null,
      expiresAt: null,
      tokenType: null,
      warmupEnabled: false,
    },
    select: { id: true },
  });
  return { success: true };
}

interface VariantInput {
  id?: string;
  name: string;
  subject?: string;
  body: string;
  weight: number;
}

interface StepInput {
  order: number;
  subject?: string;
  body: string;
  waitDays: number;
  enableABTest?: boolean;
  variants?: VariantInput[];
}

export async function createCampaign(data: {
  name: string;
  schedule: any;
  leads: { email: string; firstName?: string; lastName?: string; companyName?: string }[];
  steps: StepInput[];
}) {
  const workspace = await prisma.workspace.findFirst();
  if (!workspace) throw new Error("No workspace found");

  const schedule = readSchedule(data.schedule);
  const steps = data.steps.map((step, i) => ({
    ...step,
    subject: step.subject ?? "",
    order: i + 1,
    waitDays: i ? step.waitDays : 0,
    variants: (step.enableABTest ? (step.variants ?? []) : []).map((v) => ({
      ...v,
      subject: v.subject ?? "",
    })),
  }));
  if (!data.name.trim() || !schedule || scheduleError(schedule) || sequenceError(steps, true))
    throw new Error("Check the draft name, schedule and sequence.");
  return prisma.$transaction(async (tx) => {
    const emails = data.leads.map((lead) => lead.email.trim().toLowerCase());
    if (!emails.every(validEmail)) throw new Error("Check recipient email addresses.");
    if (emails.length) {
      if ((await excludedEmails(tx, workspace.id, emails)).size)
        throw new Error("Remove blocked, bounced and unsubscribed addresses before saving.");
    }
    const campaign = await tx.campaign.create({
      data: {
        workspaceId: workspace.id,
        name: data.name,
        status: "DRAFT",
        schedule,
      },
    });

    // Create steps with variants
    for (const step of steps) {
      const createdStep = await tx.campaignStep.create({
        data: {
          campaignId: campaign.id,
          order: step.order,
          subject: step.subject,
          body: step.body,
          waitDays: step.waitDays,
        },
      });

      // Create variants if A/B testing is enabled
      if (step.enableABTest && step.variants && step.variants.length > 0) {
        await tx.campaignStepVariant.createMany({
          data: step.variants.map((variant) => ({
            stepId: createdStep.id,
            name: variant.name,
            subject: variant.subject,
            body: variant.body,
            weight: variant.weight,
          })),
        });
      }
    }

    if (data.leads.length > 0) {
      await tx.lead.createMany({
        data: data.leads.map((lead) => ({
          campaignId: campaign.id,
          email: lead.email.trim().toLowerCase(),
          firstName: lead.firstName,
          lastName: lead.lastName,
          companyName: lead.companyName,
          status: "PENDING",
        })),
        skipDuplicates: true,
      });
    }
    return { success: true, id: campaign.id };
  });
}

export async function updateCampaign(
  id: string,
  data: {
    name: string;
    schedule: any;
    steps: (StepInput & { id?: string })[];
  },
) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${id} FOR UPDATE`;
    const campaign = await tx.campaign.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        steps: {
          orderBy: { order: "asc" },
          select: { id: true, order: true, waitDays: true, variants: { select: { id: true } } },
        },
      },
    });
    const schedule = readSchedule(data.schedule);
    const steps = data.steps.map((step, index) => ({
      ...step,
      order: index + 1,
      waitDays: index ? step.waitDays : 0,
      subject: step.subject ?? "",
      variants: (step.enableABTest ? (step.variants ?? []) : []).map((v) => ({
        ...v,
        subject: v.subject ?? "",
      })),
    }));
    if (
      campaign.status !== "DRAFT" &&
      (campaign.steps.length !== steps.length ||
        campaign.steps.some(
          (step, i) => step.id !== steps[i].id || step.order !== i + 1 || step.waitDays !== steps[i].waitDays,
        ))
    ) {
      throw new Error("Step order and delays are fixed after launching.");
    }
    if (!schedule) throw new Error("Choose a schedule.");
    const error = scheduleError(schedule) || sequenceError(steps, campaign.status === "DRAFT");
    if (error || !data.name.trim()) throw new Error(error || "Enter a campaign name.");
    await tx.campaign.update({
      where: { id },
      data: { name: data.name.trim(), schedule },
    });

    // Keep variant identities (and their email log links) on normal edits.
    // Consume each existing ID once, scoped to its original campaign/step.
    const existing = new Map(campaign.steps.map((s) => [s.id, s]));
    for (const { id: stepId, order, waitDays, subject, body, variants } of steps) {
      const prior = stepId ? existing.get(stepId) : undefined;
      if (stepId && !prior) throw new Error("Unknown or duplicate campaign step.");
      const fields = { order, waitDays, subject, body };
      const step = prior
        ? await tx.campaignStep.update({ where: { id: prior.id }, data: fields })
        : await tx.campaignStep.create({ data: { campaignId: id, ...fields } });
      existing.delete(step.id);
      const unused = new Set(prior?.variants.map((v) => v.id));
      for (const variant of variants) {
        const fields = {
          name: variant.name,
          body: variant.body,
          subject: variant.subject,
          weight: variant.weight,
        };
        if (variant.id) {
          if (!unused.delete(variant.id)) throw new Error("Unknown or duplicate campaign variant.");
          await tx.campaignStepVariant.update({ where: { id: variant.id }, data: fields });
        } else {
          await tx.campaignStepVariant.create({ data: { stepId: step.id, ...fields } });
        }
      }
      if (unused.size) await tx.campaignStepVariant.deleteMany({ where: { id: { in: [...unused] } } });
    }
    if (existing.size) await tx.campaignStep.deleteMany({ where: { id: { in: [...existing.keys()] } } });
  });

  return { success: true };
}

export async function sendReply(leadId: string, body: string, threadingInfo?: { subject?: string }) {
  await sendManualReply({ leadId, body, subject: threadingInfo?.subject });
  return { success: true };
}

export async function getThreadMessages(leadId: string) {
  const logs = await prisma.emailLog.findMany({
    where: {
      leadId,
      type: { in: ["SENT", "AI_REPLY", "REPLIED", "MANUAL_SENT"] },
    },
    orderBy: { sentAt: "asc" },
  });

  return logs.map((log) => ({
    id: log.id,
    content: log.bodySnippet || "",
    legacy: !log.deliveryKey && !log.importKey,
    sender: log.type === "REPLIED" ? "them" : "us",
    timestamp: log.sentAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    fullDate: log.sentAt.toISOString(),
  }));
}

export async function toggleCampaignStatus(id: string, currentStatus: string) {
  if (!["ACTIVE", "PAUSED", "DRAFT"].includes(currentStatus)) throw new Error("Invalid campaign state.");
  const status = currentStatus === "ACTIVE" ? "PAUSED" : "ACTIVE";
  const campaign = await prisma.campaign.findUniqueOrThrow({
    where: { id },
    include: {
      steps: { orderBy: { order: "asc" }, include: { variants: true } },
      leads: { where: { status: { in: ["PENDING", "CONTACTED"] } } },
      workspace: { select: { _count: { select: { emailAccounts: { where: { disconnectedAt: null } } } } } },
    },
  });
  if (status === "ACTIVE") {
    if (!demo && process.env.WORKERS_ENABLED !== "true") throw new Error("Campaign workers are disabled.");
    const schedule = readSchedule(campaign.schedule);
    const error = !schedule ? "Choose a schedule." : scheduleError(schedule) || sequenceError(campaign.steps);
    if (error) throw new Error(error);
    if (!campaign.workspace._count.emailAccounts)
      throw new Error("Connect an email account before launching.");
    if (!campaign.leads.some((lead) => lead.currentStep < campaign.steps.length))
      throw new Error("Add eligible leads before launching.");
  }
  await prisma.$transaction(async (tx) => {
    const updated = await tx.campaign.updateMany({
      where: { id, status: currentStatus, updatedAt: campaign.updatedAt },
      data: { status, pauseReason: null },
    });
    if (!updated.count) throw new Error("Campaign state changed. Refresh and try again.");
    if (status === "ACTIVE" && !demo) {
      await tx.lead.updateMany({
        where: {
          campaignId: id,
          status: { in: ["PENDING", "CONTACTED"] },
          currentStep: { lt: campaign.steps.length },
          nextScheduledAt: null,
          logs: { none: { campaignId: id, type: { in: ["PENDING", "FAILED"] } } },
        },
        data: { nextScheduledAt: new Date() },
      });
    }
  });
  return { success: true, status };
}

export async function deleteCampaign(id: string) {
  await prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.findUniqueOrThrow({
      where: { id },
      select: {
        workspaceId: true,
        leads: {
          where: { status: { in: ["UNSUBSCRIBED", "BOUNCED"] } },
          select: { email: true, status: true },
        },
      },
    });
    if (campaign.leads.length)
      await tx.blockedEmail.createMany({
        data: campaign.leads.map((lead) => ({
          workspaceId: campaign.workspaceId,
          email: lead.email.trim().toLowerCase(),
          reason: lead.status,
        })),
        skipDuplicates: true,
      });
    // Delete logs associated with campaign
    await tx.emailLog.deleteMany({ where: { campaignId: id } });

    // Delete steps
    await tx.campaignStep.deleteMany({ where: { campaignId: id } });

    // Delete leads
    await tx.lead.deleteMany({ where: { campaignId: id } });

    // Finally delete campaign
    await tx.campaign.delete({ where: { id } });
  });

  return { success: true };
}

export async function triggerSync() {
  if (demo) return { success: true };
  const { syncUnibox } = await import("./worker/imap-listener");
  await syncUnibox();
  return { success: true };
}

// --- Templates ---

export async function saveTemplate(name: string, content: string) {
  const workspace = await prisma.workspace.findFirst();
  if (!workspace) throw new Error("No workspace found");

  const template = await prisma.template.create({
    data: {
      workspaceId: workspace.id,
      name,
      content,
    },
  });

  return template;
}

export async function getTemplates() {
  const workspace = await prisma.workspace.findFirst();
  if (!workspace) return [];

  return await prisma.template.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
  });
}
