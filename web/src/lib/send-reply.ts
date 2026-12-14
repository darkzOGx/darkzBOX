import { createHash } from "node:crypto";
import { replyText } from "../components/reply-text";
import { demo } from "./demo";
import { prisma } from "./prisma";
import { escapeHtml, outgoingId, reserveMailbox, invalidMailbox, markBounce } from "./delivery";
import { sendEmailViaAccount } from "./email-engine";
import { suppressionReason } from "./suppression";
import { isInSendingWindow } from "./sending-window";
import { injectTracking } from "./tracking";

type Reply = { leadId: string; body: string; subject?: string; inReplyTo?: string | null };
type Automated = Reply & { incomingLogId: string; emailAccountId: string };

export async function sendAutomatedReply(input: Automated) {
  if (demo || process.env.WORKERS_ENABLED !== "true") return;
  await deliver(input, input);
}

export async function sendManualReply(input: Reply) {
  return deliver(input);
}

async function deliver(input: Reply, automation?: Automated) {
  const { leadId, body } = input;
  const text = automation ? body.trim() : replyText(body);
  if (!text) throw new Error("Enter a reply.");
  const html = automation ? escapeHtml(text).replace(/\r?\n/g, "<br>") : body;
  const payload = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Lead" WHERE id = ${leadId} FOR UPDATE`;
    const lead = await tx.lead.findUniqueOrThrow({
      where: { id: leadId },
      include: { campaign: true },
    });
    const { workspaceId } = lead.campaign;
    const incoming = await tx.emailLog.findFirst({
      where: { leadId, type: "REPLIED" },
      orderBy: { sentAt: "desc" },
    });
    if (!incoming || (await suppressionReason(tx, workspaceId, lead.email)))
      throw new Error("No eligible conversation.");
    const messages = await tx.emailLog.findMany({
      where: {
        leadId,
        campaignId: incoming.campaignId,
        type: { in: ["SENT", "REPLIED", "AI_REPLY", "MANUAL_SENT", "PENDING", "FAILED"] },
      },
      orderBy: { sentAt: "desc" },
      take: 30,
    });
    if (automation) {
      if (
        incoming.campaignId !== lead.campaignId ||
        incoming.id !== automation.incomingLogId ||
        incoming.emailAccountId !== automation.emailAccountId ||
        messages[0]?.id !== incoming.id ||
        lead.status !== "REPLIED" ||
        lead.campaign.status !== "ACTIVE" ||
        !isInSendingWindow(lead.campaign.schedule) ||
        !(await tx.replyGuyConfig.findUnique({ where: { workspaceId }, select: { enabled: true } }))?.enabled
      )
        return;
    }
    const key = automation
      ? "auto:" + incoming.id
      : "reply:" +
        createHash("sha256")
          .update(JSON.stringify([incoming.id, body]))
          .digest("hex");
    const existing = await tx.emailLog.findUnique({ where: { deliveryKey: key } });
    if (existing) {
      if (existing.type === "SENT" || automation) return;
      throw new Error("Check this send with your provider before retrying.");
    }
    if (messages[0]?.type === "PENDING") throw new Error("A reply is still pending.");
    const now = new Date();
    const account = await reserveMailbox(tx, workspaceId, incoming.emailAccountId, now);
    if (!account) throw new Error("Mailbox unavailable or at its daily limit.");
    const original = incoming.subject || "Your message";
    const subject = (input.subject || (/^re:/i.test(original) ? original : "Re: " + original)).replace(
      /[\r\n]+/g,
      " ",
    );
    const messageId = outgoingId(account.email);
    const log = await tx.emailLog.create({
      data: {
        deliveryKey: key,
        leadId,
        campaignId: incoming.campaignId,
        emailAccountId: account.id,
        type: demo ? "SENT" : "PENDING",
        subject,
        bodySnippet: html,
        messageId,
        sentAt: now,
      },
    });
    return {
      log,
      account,
      to: lead.email,
      subject,
      messageId,
      inReplyTo: incoming.messageId ?? undefined,
      references: [
        ...new Set(
          [
            ...messages
              .reverse()
              .filter((m) => m.type !== "FAILED")
              .map((m) => m.messageId),
            incoming.messageId,
          ].filter(Boolean),
        ),
      ].join(" "),
    };
  });
  if (!payload || demo) return;
  const { account, log, ...mail } = payload;
  try {
    await sendEmailViaAccount(account, {
      ...mail,
      html: injectTracking(html, log.id),
      text,
      automated: !!automation,
    });
  } catch (error) {
    const bounced = invalidMailbox(error);
    await prisma.$transaction(async (tx) => {
      await tx.emailLog.update({ where: { id: log.id }, data: { type: bounced ? "BOUNCED" : "FAILED" } });
      if (bounced) await markBounce(tx, account.workspaceId, mail.to);
    });
    throw new Error("SMTP delivery could not be confirmed.");
  }
  await prisma.emailLog.update({
    where: { id: log.id },
    data: { type: automation ? "AI_REPLY" : "SENT", sentAt: new Date() },
  });
}
