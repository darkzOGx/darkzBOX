import assert from "node:assert/strict";
import test from "node:test";
import { simpleParser } from "mailparser";
import { testDatabase } from "./helpers/database";
import { localMailbox } from "./helpers/mailbox";

test("campaign jobs stay idempotent through pause, quota rollover, retries, follow-ups and suppression", async () => {
  const storage = await testDatabase();
  const mail = await localMailbox();
  const { prisma } = await import("../src/lib/prisma");
  const { deliverStep } = await import("../src/worker/campaign-queue");
  const { toggleCampaignStatus, deleteCampaign, disconnectEmailAccount, addEmailAccount, updateCampaign } =
    await import("../src/actions");
  const { suppressionReason } = await import("../src/lib/suppression");
  try {
    const { id: workspaceId } = await prisma.workspace.create({ data: { name: "fixture" } });
    const account = await prisma.emailAccount.create({
      data: {
        ...mail.account,
        workspaceId,
        dailyLimit: 1,
        sentToday: 1,
        lastSentAt: new Date("2025-01-01T00:00:00Z"),
      },
    });
    const campaign = await prisma.campaign.create({
      data: {
        workspaceId,
        name: "Demo",
        schedule: {
          days: [1, 2, 3, 4, 5, 6, 7],
          start: "00:00",
          end: "23:59",
          timezone: new Date().getUTCHours() === 23 ? "Asia/Tokyo" : "UTC",
        },
        steps: {
          create: [
            { order: 1, subject: "Hi {{firstName}}", body: "<p>Meet {{companyName}}</p>" },
            { order: 2, subject: "Follow up", body: "Later", waitDays: 2 },
          ],
        },
      },
    });
    const campaignId = campaign.id;
    const lead = await prisma.lead.create({
      data: {
        campaignId,
        email: "first@example.org",
        firstName: "Avery",
        companyName: "<b>Test</b>",
      },
    });
    const job = { leadId: lead.id, campaignId, stepOrder: 1 };
    await assert.rejects(toggleCampaignStatus(campaignId, "DRAFT"), /workers are disabled/);
    process.env.WORKERS_ENABLED = "true";
    await toggleCampaignStatus(campaignId, "DRAFT");
    await assert.rejects(
      updateCampaign(campaignId, {
        name: "Changed",
        schedule: campaign.schedule,
        steps: [{ order: 1, subject: "replacement", body: "Hi", waitDays: 0 }],
      }),
      /fixed after launching/,
    );
    await toggleCampaignStatus(campaignId, "ACTIVE");
    await deliverStep(job);
    assert.equal(mail.delivered.length, 0);
    await toggleCampaignStatus(campaignId, "PAUSED");
    await Promise.all([deliverStep(job), deliverStep(job)]);
    assert.equal(mail.delivered.length, 1);
    const parsed = await simpleParser(mail.delivered[0]);
    assert.equal(parsed.subject, "Hi Avery");
    assert.ok(parsed.html && parsed.html.includes("&lt;b&gt;Test&lt;/b&gt;"));
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    assert.equal(after.assignedAccountId, account.id);
    assert.equal(after.currentStep, 1);
    assert.ok(after.nextScheduledAt && after.nextScheduledAt.getTime() > Date.now() + 86_400_000);
    const second = { ...job, stepOrder: 2 };
    await deliverStep(second);
    assert.equal(mail.delivered.length, 1);
    await prisma.lead.update({ where: { id: lead.id }, data: { nextScheduledAt: new Date(0) } });
    await deliverStep(second);
    assert.equal(mail.delivered.length, 1, "daily limit must still hold");
    await prisma.emailAccount.update({ where: { id: account.id }, data: { lastSentAt: new Date(0) } });
    await prisma.lead.update({ where: { id: lead.id }, data: { nextScheduledAt: new Date(0) } });
    await Promise.all([deliverStep(second), deliverStep(second)]);
    assert.equal(mail.delivered.length, 2);
    assert.equal((await prisma.emailAccount.findUniqueOrThrow({ where: { id: account.id } })).sentToday, 1);
    assert.equal((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).nextScheduledAt, null);
    const blocked = await prisma.lead.create({
      data: { email: "skip_me@example.org", campaignId, nextScheduledAt: new Date(0) },
    });
    await prisma.blockedEmail.create({ data: { workspaceId, email: "SKIP_ME@example.org" } });
    await deliverStep({ ...job, leadId: blocked.id });
    assert.equal(await suppressionReason(prisma, workspaceId, "skipAme@example.org"), null);
    assert.equal((await prisma.lead.findUniqueOrThrow({ where: { id: blocked.id } })).status, "UNSUBSCRIBED");

    const failed = await prisma.lead.create({
      data: { email: "failed@example.org", campaignId, nextScheduledAt: new Date(0) },
    });
    const retry = { ...job, leadId: failed.id };
    await prisma.emailAccount.update({
      where: { id: account.id },
      data: { lastSentAt: new Date(0), smtpPass: "refused" },
    });
    await assert.rejects(deliverStep(retry), /needs review/);
    await prisma.emailAccount.update({
      where: { id: account.id },
      data: { lastSentAt: new Date(0), smtpPass: "fixture" },
    });
    assert.equal((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).status, "PAUSED");
    await toggleCampaignStatus(campaignId, "PAUSED");
    await deliverStep(retry);
    assert.equal(mail.delivered.length, 2);
    assert.equal(await prisma.emailLog.count({ where: { leadId: failed.id, type: "FAILED" } }), 1);
    const missing = await prisma.lead.create({
      data: { email: "missing@example.org", campaignId, nextScheduledAt: new Date(0) },
    });
    await deliverStep({ ...job, leadId: missing.id });
    assert.equal(await suppressionReason(prisma, workspaceId, missing.email), "Blocked");
    assert.equal(await prisma.emailLog.count({ where: { leadId: missing.id, type: "BOUNCED" } }), 1);
    await disconnectEmailAccount(account.id);
    const disconnected = await prisma.emailAccount.findUniqueOrThrow({ where: { id: account.id } });
    assert.ok(disconnected.disconnectedAt && !disconnected.smtpPass && !disconnected.imapPass);
    assert.equal(await prisma.emailLog.count({ where: { leadId: failed.id } }), 1);
    const form = new FormData();
    for (const [key, value] of Object.entries(mail.account)) form.append(key, String(value));
    assert.deepEqual(await addEmailAccount(form), { success: true });
    assert.equal(await prisma.emailAccount.count(), 1);
    assert.equal(
      (await prisma.emailAccount.findUniqueOrThrow({ where: { id: account.id } })).disconnectedAt,
      null,
    );
    await prisma.lead.update({ where: { id: lead.id }, data: { status: "BOUNCED" } });
    await deleteCampaign(campaignId);
    assert.equal(await suppressionReason(prisma, workspaceId, lead.email), "Blocked");
  } finally {
    await mail.close();
    await prisma.$disconnect();
    await storage.close();
  }
});
