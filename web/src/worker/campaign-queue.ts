import { DateTime } from "luxon";
import { Queue, Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { replaceSpintax, replaceVariables } from "../lib/spintax";
import { isInSendingWindow, eligibleForStep } from "../lib/sending-window";
import { suppressionReason } from "../lib/suppression";
import { sendEmailViaAccount } from "../lib/email-engine";
import { escapeHtml, outgoingId, reserveMailbox, invalidMailbox, markBounce } from "../lib/delivery";
import { CAMPAIGN_QUEUE_NAME, redisConnection } from "../lib/queues";
import { injectTracking } from "../lib/tracking";
import { sequenceError, messageText } from "../app/campaigns/model";

type Task = { leadId: string; campaignId: string; stepOrder: number };

async function reserve({ leadId, campaignId, stepOrder }: Task, now: Date) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Lead" WHERE id = ${leadId} FOR UPDATE`;
    const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { campaign: true } });
    if (
      !lead ||
      !eligibleForStep(lead, campaignId, stepOrder) ||
      !lead.nextScheduledAt ||
      lead.nextScheduledAt > now
    )
      return;

    const { campaign } = lead;
    const defer = async (delay: number | null) => {
      await tx.lead.update({
        where: { id: leadId },
        data: {
          nextScheduledAt: delay ? new Date(now.getTime() + delay) : null,
        },
      });
    };
    if (!isInSendingWindow(campaign.schedule, DateTime.fromJSDate(now))) return defer(60_000);
    const step = await tx.campaignStep.findFirst({
      where: { campaignId, order: stepOrder },
      include: { variants: true },
    });
    if (!step || sequenceError([step])) return defer(null);
    const key = JSON.stringify([campaignId, leadId, stepOrder]);
    if (await tx.emailLog.findUnique({ where: { deliveryKey: key }, select: { id: true } }))
      return defer(null);
    const reason = await suppressionReason(tx, campaign.workspaceId, lead.email);
    if (reason) {
      await tx.lead.update({
        where: { id: leadId },
        data: {
          status: reason === "Bounced" ? "BOUNCED" : "UNSUBSCRIBED",
          nextScheduledAt: null,
        },
      });
      return;
    }
    let roll = Math.random() * 100;
    const variant = step.variants.find((v) => (roll -= v.weight) < 0);
    const copy = variant ?? step;
    const variables = {
      ...(lead.variables && typeof lead.variables === "object" ? lead.variables : {}),
      email: lead.email,
      firstName: lead.firstName,
      lastName: lead.lastName,
      companyName: lead.companyName,
    };
    const escaped = Object.fromEntries(Object.entries(variables).map(([k, value]) => [k, escapeHtml(value)]));
    const subject = replaceVariables(replaceSpintax(copy.subject ?? ""), variables).replace(/[\r\n]+/g, " ");
    const body = replaceVariables(replaceSpintax(copy.body), escaped);
    if (!subject.trim() || !messageText(body)) {
      // Personalization can erase an entire message. Let the operator correct the template.
      await tx.campaign.update({
        where: { id: campaignId },
        data: {
          status: "PAUSED",
          pauseReason:
            "Personalization left a blank subject or message in step " +
            stepOrder +
            ". Add fallback text before resuming.",
        },
      });
      return defer(null);
    }
    const account = await reserveMailbox(tx, campaign.workspaceId, lead.assignedAccountId, now);
    if (!account) return defer(60_000);
    const messageId = outgoingId(account.email);
    const log = await tx.emailLog.create({
      data: {
        deliveryKey: key,
        leadId,
        campaignId,
        emailAccountId: account.id,
        type: "PENDING",
        subject,
        bodySnippet: body,
        variantId: variant?.id,
        messageId,
        sentAt: now,
      },
    });
    await tx.lead.update({
      where: { id: leadId },
      data: { nextScheduledAt: null, assignedAccountId: account.id },
    });
    return { account, log, to: lead.email, subject, body, messageId };
  });
}

export async function deliverStep(task: Task, now = new Date()) {
  if (process.env.WORKERS_ENABLED !== "true" || process.env.DARKZBOX_DEMO === "1") return;
  const payload = await reserve(task, now);
  if (!payload) return;
  const { account, log, to, subject, body, messageId } = payload;
  try {
    await sendEmailViaAccount(account, {
      to,
      subject,
      messageId,
      html: injectTracking(body, log.id),
      text: messageText(body),
    });
  } catch (error) {
    const bounced = invalidMailbox(error);
    await prisma.$transaction(async (tx) => {
      await tx.emailLog.update({ where: { id: log.id }, data: { type: bounced ? "BOUNCED" : "FAILED" } });
      if (bounced) await markBounce(tx, account.workspaceId, to);
      else
        await tx.campaign.updateMany({
          where: { id: task.campaignId, status: "ACTIVE" },
          data: {
            status: "PAUSED",
            pauseReason: "Delivery could not be confirmed. Check your mailbox before resuming.",
          },
        });
    });
    if (bounced) return;
    // An SMTP disconnect can happen after acceptance. Do not replay the send.
    throw new Error("Campaign delivery needs review.");
  }

  const { leadId, campaignId, stepOrder } = task;
  await prisma.$transaction(async (tx) => {
    const sentAt = new Date();
    await tx.emailLog.update({ where: { id: log.id }, data: { type: "SENT", sentAt } });
    const next = await tx.campaignStep.findFirst({ where: { campaignId, order: stepOrder + 1 } });
    await tx.lead.updateMany({
      where: { id: leadId, campaignId, status: { in: ["PENDING", "CONTACTED"] }, currentStep: stepOrder - 1 },
      data: {
        currentStep: stepOrder,
        status: "CONTACTED",
        nextScheduledAt: next
          ? new Date(sentAt.getTime() + Math.max(60_000, next.waitDays * 86_400_000))
          : null,
      },
    });
  });
}

// Postgres owns due dates. Rebuild queued work after a Redis outage or a process restart.
export async function enqueueDue(queue: Queue<Task>) {
  const due = await prisma.lead.findMany({
    where: {
      nextScheduledAt: { lte: new Date() },
      campaign: { status: "ACTIVE" },
      status: { in: ["PENDING", "CONTACTED"] },
    },
    select: { id: true, campaignId: true, currentStep: true },
    orderBy: [{ nextScheduledAt: "asc" }, { id: "asc" }],
    take: 200,
  });
  if (due.length)
    await queue.addBulk(
      due.map(({ id, campaignId, currentStep }) => ({
        name: "send-email",
        data: { leadId: id, campaignId, stepOrder: currentStep + 1 },
        opts: {
          jobId: [campaignId, id, currentStep + 1].join("-"),
          removeOnComplete: true,
          removeOnFail: true,
        },
      })),
    );
}

export function startCampaignWorker() {
  const connection = redisConnection();
  const queue = new Queue<Task>(CAMPAIGN_QUEUE_NAME, {
    connection: { ...connection, maxRetriesPerRequest: 1 },
  });
  const worker = new Worker<Task>(CAMPAIGN_QUEUE_NAME, (job) => deliverStep(job.data), { connection });
  const report = () => console.error("[Campaigns] Check Redis, database and held deliveries.");
  worker.on("error", report).on("failed", report);
  queue.on("error", report);
  let active = false;
  async function recover() {
    if (active) return;
    active = true;
    try {
      await enqueueDue(queue);
    } catch {
      report();
    } finally {
      active = false;
    }
  }
  const timer = setInterval(recover, 5000);
  void recover();
  return async () => {
    clearInterval(timer);
    await Promise.all([worker.close(), queue.close()]);
  };
}
