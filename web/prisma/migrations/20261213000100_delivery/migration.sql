BEGIN;
-- Existing ambiguous addresses need a human decision. Never delete a mailbox or its history.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "EmailAccount" GROUP BY "workspaceId", lower(trim(email)) HAVING count(*) > 1)
  THEN RAISE EXCEPTION 'Resolve duplicate mailbox addresses before upgrading';
  END IF;
END $$;
UPDATE "EmailAccount" SET email = lower(trim(email)) WHERE email <> lower(trim(email));
ALTER TABLE "EmailAccount" ADD COLUMN "imapCursor" JSONB, ADD COLUMN "disconnectedAt" TIMESTAMP(3);
CREATE INDEX "Lead_nextScheduledAt_id_idx" ON "Lead"("nextScheduledAt", id);
CREATE UNIQUE INDEX "EmailAccount_workspaceId_email_key" ON "EmailAccount"("workspaceId", "email");

ALTER TABLE "EmailLog" ADD COLUMN "importKey" TEXT, ADD COLUMN "deliveryKey" TEXT;
CREATE UNIQUE INDEX "EmailLog_importKey_key" ON "EmailLog"("importKey");
CREATE UNIQUE INDEX "EmailLog_deliveryKey_key" ON "EmailLog"("deliveryKey");
CREATE INDEX "EmailLog_emailAccountId_messageId_idx" ON "EmailLog"("emailAccountId", "messageId");
CREATE INDEX "EmailLog_leadId_sentAt_idx" ON "EmailLog"("leadId", "sentAt");

ALTER TABLE "SenderCampaign" ADD COLUMN "skippedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "subjectSnapshot" TEXT, ADD COLUMN "bodySnapshot" TEXT;
ALTER TABLE "SenderConfig" ADD COLUMN "attemptedToday" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastAttemptAt" TIMESTAMP(3);
CREATE INDEX "SenderLog_campaignId_status_idx" ON "SenderLog"("campaignId", "status");
CREATE INDEX "SenderLog_status_sentAt_idx" ON "SenderLog"("status", "sentAt");

UPDATE "SenderCampaign" SET status = 'FAILED',
  "lastError" = 'Legacy delivery stopped. Check provider history before creating another campaign.'
  WHERE status IN ('RUNNING', 'PAUSED') AND "subjectSnapshot" IS NULL;
UPDATE "SenderConfig" s SET "attemptedToday" = a.count, "lastAttemptAt" = a.latest
FROM (
  SELECT c."workspaceId", count(*)::integer, max(l."sentAt") AS latest
  FROM "SenderLog" l JOIN "SenderCampaign" c ON c.id = l."campaignId"
  WHERE l."sentAt" >= date_trunc('day', now() AT TIME ZONE 'UTC')
  GROUP BY c."workspaceId"
) a WHERE a."workspaceId" = s."workspaceId";

-- Do not replay legacy work merely because a new worker starts.
ALTER TABLE "Campaign" ADD COLUMN "pauseReason" TEXT;
UPDATE "Campaign" SET status = 'PAUSED', "pauseReason" = 'Paused during upgrade. Review your contacts, sequence and schedule before resuming.' WHERE status = 'ACTIVE';
UPDATE "ReplyGuyConfig" SET enabled = false WHERE enabled;
COMMIT;
