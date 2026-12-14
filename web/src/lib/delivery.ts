import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

// Serialize quota reservations across campaigns, inbox replies and automation.
// The transaction commits before SMTP. A lost acknowledgement still costs a slot.
export async function reserveMailbox(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  assignedId: string | null,
  now: Date,
) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const [candidate] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "EmailAccount"
    WHERE "disconnectedAt" IS NULL AND "workspaceId" = ${workspaceId} AND (${assignedId}::text IS NULL OR id = ${assignedId})
      AND "dailyLimit" > 0
      AND ("lastSentAt" IS NULL OR "lastSentAt" < ${start} OR "sentToday" < "dailyLimit")
    ORDER BY "lastSentAt" ASC NULLS FIRST, id LIMIT 1 FOR UPDATE`;
  if (!candidate) return null;
  const account = await tx.emailAccount.findUniqueOrThrow({ where: candidate });
  const today = account.lastSentAt && account.lastSentAt >= start ? account.sentToday : 0;
  await tx.emailAccount.update({
    where: candidate,
    data: { sentToday: today + 1, lastSentAt: now },
    select: { id: true },
  });
  return account;
}

export function outgoingId(email: string) {
  return "<" + randomUUID() + "@" + email.split("@")[1] + ">";
}

export function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Only a permanent recipient rejection with an explicit bad-mailbox code is a
// hard bounce. Policy errors, greylisting, authentication and timeouts aren't.
export function invalidMailbox(error: unknown) {
  const smtp = error as { command?: string; response?: string; responseCode?: number };
  return (
    smtp?.command === "RCPT TO" &&
    (smtp.responseCode ?? 0) >= 500 &&
    /^5\d\d[ -]5\.1\.1(?:\s|$)/.test(smtp.response ?? "")
  );
}

export async function markBounce(tx: Prisma.TransactionClient, workspaceId: string, email: string) {
  const address = email.trim().toLowerCase();
  await tx.blockedEmail.createMany({
    data: [{ workspaceId, email: address, reason: "BOUNCED" }],
    skipDuplicates: true,
  });
  await tx.lead.updateMany({
    where: {
      email: { in: [address], mode: "insensitive" },
      campaign: { workspaceId },
      status: { not: "UNSUBSCRIBED" },
    },
    data: { status: "BOUNCED", nextScheduledAt: null },
  });
}
