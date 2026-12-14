import type { Prisma, SenderLog } from "@prisma/client";
import { invalidMailbox, markBounce } from "@/lib/delivery";
import { validEmail } from "@/components/lead-csv";
import { replyText } from "@/components/reply-text";
import { prisma } from "@/lib/prisma";
import { createSmtpTransport, validateSmtpConnection } from "@/lib/sender-smtp";
import { personalize } from "@/lib/sender-template";
import { suppressionReason } from "@/lib/suppression";

const uncertain = "SMTP acceptance unknown. Check provider history before sending again.";
const staleAfter = 10 * 60_000;

type Outcome =
  | { status: "SENT" }
  | { status: "SKIPPED"; reason: string }
  | { status: "FAILED"; reason: string; pause: boolean };

async function settle(tx: Prisma.TransactionClient, log: SenderLog, outcome: Outcome, now: Date) {
  // Either the original worker or crash recovery may finish a claim. Only the winner counts it.
  const { count } = await tx.senderLog.updateMany({
    where: { id: log.id, status: outcome.status === "SKIPPED" ? "PENDING" : "IN_FLIGHT" },
    data: { status: outcome.status, error: "reason" in outcome ? outcome.reason : null, sentAt: now },
  });
  if (!count) return;
  const totals = await tx.senderCampaign.update({
    where: { id: log.campaignId },
    data:
      outcome.status === "SENT"
        ? { sentCount: { increment: 1 } }
        : outcome.status === "SKIPPED"
          ? { skippedCount: { increment: 1 } }
          : {
              failedCount: { increment: 1 },
              lastError: outcome.reason,
              ...(outcome.pause && { status: "PAUSED" }),
            },
  });
  if (totals.sentCount + totals.failedCount + totals.skippedCount === totals.totalLeads) {
    await tx.senderCampaign.update({
      where: { id: log.campaignId },
      data: { status: totals.failedCount && !totals.sentCount ? "FAILED" : "COMPLETED", completedAt: now },
    });
  }
}

async function claim(tx: Prisma.TransactionClient, workspaceId: string, now: Date) {
  // This row serializes the workspace's budget and claims across app instances. Release it before SMTP.
  await tx.$queryRaw`SELECT id FROM "SenderConfig" WHERE "workspaceId" = ${workspaceId} FOR UPDATE`;
  const current = await tx.senderLog.findFirst({ where: { campaign: { workspaceId }, status: "IN_FLIGHT" } });
  if (current) {
    // A crash after acceptance cannot be distinguished from a crash before connection. Never replay.
    if (now.getTime() - current.sentAt.getTime() >= staleAfter)
      await settle(tx, current, { status: "FAILED", reason: uncertain, pause: true }, now);
    return;
  }
  const [next] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "SenderCampaign"
    WHERE "workspaceId" = ${workspaceId} AND status = 'RUNNING'
    ORDER BY "startedAt", id LIMIT 1 FOR UPDATE`;
  if (!next) return;
  const campaign = await tx.senderCampaign.findUniqueOrThrow({ where: { id: next.id } });
  const { subjectSnapshot, bodySnapshot, leadGroupId } = campaign;
  const log = await tx.senderLog.findFirst({
    where: { campaignId: next.id, status: "PENDING" },
    orderBy: { id: "asc" },
  });
  if (!subjectSnapshot || !bodySnapshot || !log) {
    await tx.senderCampaign.update({
      where: { id: next.id },
      data: {
        status: "FAILED",
        completedAt: now,
        lastError: "Recipient history unavailable. Check provider history before creating another campaign.",
      },
    });
    return;
  }

  const lead = await tx.senderLead.findUnique({
    where: {
      groupId_email: { groupId: leadGroupId, email: log.email },
      group: { workspaceId },
    },
  });
  if (!lead) {
    await settle(tx, log, { status: "SKIPPED", reason: "Removed from group" }, now);
    return;
  }
  const reason = validEmail(log.email)
    ? await suppressionReason(tx, workspaceId, log.email)
    : "Invalid address";
  if (reason) {
    await settle(tx, log, { status: "SKIPPED", reason }, now);
    return;
  }

  const config = await tx.senderConfig.findUnique({ where: { workspaceId } });
  try {
    if (!config || !validEmail(config.fromEmail) || config.dailyLimit < 1 || config.delayBetween < 0)
      throw new Error("Missing or invalid sender configuration.");
    validateSmtpConnection(config);
  } catch {
    await tx.senderCampaign.update({
      where: { id: next.id },
      data: { status: "PAUSED", lastError: "Review Sender SMTP settings before resuming." },
    });
    return;
  }

  const { lastAttemptAt, attemptedToday, delayBetween, dailyLimit } = config;
  const sameDay =
    lastAttemptAt && lastAttemptAt.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
  const used = sameDay ? attemptedToday : 0;
  if (used >= dailyLimit || (lastAttemptAt && now.getTime() - lastAttemptAt.getTime() < delayBetween * 1000))
    return;

  // Commit the attempt and charge together before making a non-transactional external call.
  await tx.senderLog.update({
    where: { id: log.id, status: "PENDING" },
    data: { status: "IN_FLIGHT", sentAt: now },
  });
  await tx.senderConfig.update({
    where: { workspaceId },
    data: { attemptedToday: used + 1, lastAttemptAt: now },
    select: { id: true },
  });
  return { log, config, lead, subjectSnapshot, bodySnapshot };
}

async function deliver(job: NonNullable<Awaited<ReturnType<typeof claim>>>): Promise<Outcome> {
  const { config, log, lead, subjectSnapshot, bodySnapshot } = job;
  const transport = createSmtpTransport(config);
  try {
    const html = personalize(bodySnapshot, lead, true);
    const info = await transport.sendMail({
      from: { name: config.fromName || "", address: config.fromEmail },
      to: log.email,
      subject: personalize(subjectSnapshot, lead).replace(/[\r\n]+/g, " "),
      html,
      text: replyText(html),
    });
    if (info.accepted.length === 1) return { status: "SENT" };
    return { status: "FAILED", reason: uncertain, pause: true };
  } catch (error) {
    // Persist only known diagnostic categories, never provider responses or credentials.
    const { command, code, responseCode } = error as {
      command?: string;
      code?: string;
      responseCode?: number;
    };
    if (invalidMailbox(error)) {
      await prisma.$transaction((tx) => markBounce(tx, config.workspaceId, log.email));
      return { status: "FAILED", reason: "Recipient mailbox rejected (5.1.1).", pause: false };
    }
    if (code === "EAUTH") return { status: "FAILED", reason: "SMTP authentication failed.", pause: true };
    if (responseCode && responseCode >= 400 && responseCode < 600)
      return {
        status: "FAILED",
        reason: "SMTP rejected the message (" + responseCode + ").",
        pause: command !== "RCPT TO" || responseCode < 500,
      };
    return { status: "FAILED", reason: uncertain, pause: true };
  } finally {
    transport.close();
  }
}

function enabled() {
  return process.env.DARKZBOX_DEMO !== "1" && process.env.WORKERS_ENABLED === "true";
}

/** One single-admin poll. Read the workspace again so the worker can start before onboarding. */
export async function runSenderOnce(now = new Date()) {
  if (!enabled()) return;
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) return;
  const pending = await prisma.senderCampaign.findFirst({
    where: {
      workspaceId: workspace.id,
      OR: [{ status: "RUNNING" }, { logs: { some: { status: "IN_FLIGHT" } } }],
    },
    select: { id: true },
  });
  if (!pending) return;
  const job = await prisma.$transaction((tx) => claim(tx, workspace.id, now));
  if (!job) return;
  const outcome = await deliver(job);
  await prisma.$transaction((tx) => settle(tx, job.log, outcome, now));
}

export function startSenderWorker() {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  async function poll() {
    try {
      await runSenderOnce();
    } catch {
      console.error("[Sender] Delivery worker interrupted. Check storage and configuration.");
    }
    if (!stopped) timer = setTimeout(poll, 2500);
  }
  if (enabled()) void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
