import assert from "node:assert/strict";
import test from "node:test";
import { Settings } from "luxon";
import { simpleParser } from "mailparser";
import { testDatabase } from "./helpers/database";
import { localMailbox } from "./helpers/mailbox";

const text = (value: string) => ({ type: "text", text: value });
const reply = (...content: object[]) => Response.json({ stop_reason: "end_turn", content });

test("automatic replies check eligibility through provider generation and local SMTP delivery", async (t) => {
  const database = await testDatabase();
  const { prisma } = await import("@/lib/prisma");
  const { prepareReplyJob, runReplyJob, isAutomatedSender, generateAIResponse, processIncomingEmailReply } =
    await import("@/lib/reply-guy");
  const { startReplyWorker, closeReplyWorker } = await import("@/worker/reply-guy-queue");
  assert.equal(startReplyWorker(), undefined);

  const mailbox = await localMailbox();
  const messages = mailbox.delivered;
  const clock = Settings.now;
  t.after(async () => {
    Settings.now = clock;
    await mailbox.close();
    await prisma.$disconnect();
    await database.close();
  });
  await t.test("mailparser headers reject loops, automated senders, bounces and mailing lists", async () => {
    for (const line of [
      "Auto-Submitted: auto-replied",
      "Precedence: bulk",
      "List-Id: customers",
      "X-Auto-Response-Suppress: All",
      "Return-Path: <>",
      "Content-Type: multipart/report",
    ]) {
      const { headers } = await simpleParser(line + "\r\n\r\nMessage");
      assert.equal(isAutomatedSender("someone@example.org", headers), true, line);
    }
    for (const name of ["no-reply", "noreply", "mailer-daemon", "postmaster"]) {
      assert.equal(isAutomatedSender(name + "@example.org", new Map()), true);
    }
    const { headers } = await simpleParser(
      "Auto-Submitted: no\r\nReturn-Path: <user@example.org>\r\n\r\nMessage",
    );
    assert.equal(isAutomatedSender("user@example.org", headers), false);
  });

  process.env.ANTHROPIC_BASE_URL = "https://api.anthropic.com";
  process.env.ANTHROPIC_MODEL = "";
  const responses = [
    reply({ type: "thinking", thinking: "private" }, text("First"), text("Second")),
    reply(text("[NO_REPLY]")),
    reply(text(" ")),
    Response.json({ stop_reason: "max_tokens", content: [text("cut off")] }),
    Response.json({ stop_reason: "refusal", content: [text("refused")] }),
    Response.json({}, { status: 429 }),
  ];
  const requests = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(String(url), "https://api.anthropic.com/v1/messages");
    assert.equal(new Headers(init.headers).get("x-api-key"), "fixture-key");
    const sent = JSON.parse(String(init.body));
    assert.equal(sent.model, process.env.ANTHROPIC_MODEL || "claude-haiku-5-5");
    assert.match(sent.system, /Fixture context/);
    assert.doesNotMatch(sent.system, /<p>/);
    assert.equal(sent.messages[0].role, "user");
    assert.equal(JSON.parse(sent.messages[0].content).body, "Can we meet?");
    return responses.shift() ?? reply(text("Yes, <Tuesday> works."));
  });

  await t.test("real SDK adapter accepts only complete text and never retries a rate limit", async () => {
    const input = {
      apiKey: "fixture-key",
      context: "<p>Fixture context</p>",
      prompt: null,
      subject: "Meeting",
      body: "Can we meet?",
    };
    assert.equal(await generateAIResponse(input), "First\nSecond");
    process.env.ANTHROPIC_MODEL = "fixture-model";
    for (let i = 0; i < 4; i++) assert.equal(await generateAIResponse(input), undefined);
    await assert.rejects(generateAIResponse(input), { status: 429 });
    assert.equal(requests.mock.callCount(), 6);
    requests.mock.resetCalls();
  });

  Settings.now = () => Date.parse("2026-12-14T12:00:00Z");
  const schedule = { days: [1], start: "09:00", end: "17:00", timezone: "UTC" };
  const { id: workspaceId } = await prisma.workspace.create({ data: { name: "Mock" } });
  const { id: campaignId } = await prisma.campaign.create({
    data: { workspaceId, name: "Example", schedule, status: "ACTIVE" },
  });
  const { id: emailAccountId } = await prisma.emailAccount.create({
    data: { workspaceId, ...mailbox.account },
  });
  const senderEmail = "person@example.org";
  const { id: leadId } = await prisma.lead.create({
    data: { campaignId, email: senderEmail, status: "REPLIED", assignedAccountId: emailAccountId },
  });
  const thread = { leadId, campaignId, emailAccountId };
  await prisma.emailLog.create({
    data: {
      ...thread,
      type: "SENT",
      messageId: "<first@example.org>",
      sentAt: new Date(Date.now() - 3600_000),
    },
  });
  const { id: incomingLogId } = await prisma.emailLog.create({
    data: {
      ...thread,
      type: "REPLIED",
      messageId: "<incoming@example.org>",
      subject: "RE: Meeting",
      bodySnippet: "Can we meet?",
      sentAt: new Date(Date.now() - 30_000),
    },
  });
  const incoming = { incomingLogId, senderEmail, headers: new Map<string, string>() };
  const config = {
    workspaceId,
    enabled: true,
    anthropicApiKey: "fixture-key",
    businessContext: "<p>Fixture context</p>",
  };
  await prisma.replyGuyConfig.create({ data: config });
  process.env.WORKERS_ENABLED = "true";
  assert.equal(await prepareReplyJob(incoming), undefined, "the opt-in cannot enable historical mail");
  await prisma.replyGuyConfig.update({
    where: { workspaceId },
    data: { updatedAt: new Date(Date.now() - 3600_000) },
  });
  const job = await prepareReplyJob(incoming);
  assert.ok(job);
  assert.deepEqual(Object.keys(job).sort(), ["fingerprint", "incomingLogId"]);

  await t.test(
    "skip disabled workers, opt-outs, paused campaigns, wrong senders and recent replies",
    async () => {
      process.env.WORKERS_ENABLED = "false";
      await runReplyJob(job);
      process.env.WORKERS_ENABLED = "true";
      assert.equal(await prepareReplyJob({ ...incoming, senderEmail: "other@example.org" }), undefined);
      const where = { id: campaignId };
      await prisma.campaign.update({ where, data: { status: "PAUSED" } });
      await runReplyJob(job);
      await prisma.campaign.update({
        where,
        data: { status: "ACTIVE", schedule: { ...schedule, days: [] } },
      });
      assert.equal(await runReplyJob(job), undefined);
      await prisma.campaign.update({ where, data: { schedule: { ...schedule, days: [2] } } });
      assert.equal(await runReplyJob(job), "delay");
      await prisma.campaign.update({ where, data: { schedule } });
      await prisma.blockedEmail.create({ data: { workspaceId, email: senderEmail } });
      await runReplyJob(job);
      await prisma.blockedEmail.deleteMany({ where: { workspaceId } });
      await prisma.emailLog.update({
        where: { id: incomingLogId },
        data: { bodySnippet: "Please unsubscribe me." },
      });
      assert.equal(await prepareReplyJob(incoming), undefined);
      await prisma.emailLog.update({ where: { id: incomingLogId }, data: { bodySnippet: "Can we meet?" } });
      for (const type of ["AI_REPLY", "MANUAL_SENT", "PENDING", "FAILED"]) {
        const log = await prisma.emailLog.create({
          data: { ...thread, type, sentAt: new Date(Date.now() - (type === "AI_REPLY" ? 90_000 : 0)) },
        });
        await runReplyJob(job);
        await prisma.emailLog.delete({ where: { id: log.id } });
      }
      assert.equal(requests.mock.callCount(), 0);
      assert.equal(messages.length, 0);
    },
  );

  await t.test("a block added while the SDK is generating a response cancels the send", async () => {
    requests.mock.mockImplementationOnce(async () => {
      await prisma.blockedEmail.create({ data: { workspaceId, email: senderEmail } });
      return reply(text("Must never send"));
    });
    await runReplyJob(job);
    assert.equal(requests.mock.callCount(), 1);
    assert.equal(messages.length, 0);
    assert.equal(await prisma.emailLog.count({ where: { leadId, type: "AI_REPLY" } }), 0);
    await prisma.blockedEmail.deleteMany({ where: { workspaceId } });
    requests.mock.resetCalls();
  });

  await t.test(
    "SMTP delivery uses the original thread and logs one AI_REPLY even if the job is replayed",
    async () => {
      if (process.env.TEST_REDIS_PORT) {
        const { Queue } = await import("bullmq");
        const { redisConnection } = await import("@/lib/queues");
        process.env.REDIS_HOST = "127.0.0.1";
        process.env.REDIS_PORT = process.env.TEST_REDIS_PORT;
        process.env.REDIS_DB = "14";
        const queue = new Queue("reply-guy-queue", {
          connection: { ...redisConnection(), maxRetriesPerRequest: 1, retryStrategy: () => null },
        });
        t.after(() => queue.close());
        const id = "reply-" + incomingLogId;
        const counts = await queue.getJobCounts();
        assert.ok(
          Object.values(counts).every((count) => count === 0),
          "Use an empty test queue",
        );
        try {
          await processIncomingEmailReply(incoming);
          await processIncomingEmailReply(incoming);
          const saved = await queue.getJob(id);
          assert.ok(saved);
          assert.deepEqual(saved.data, job);
          const where = { id: campaignId };
          await prisma.campaign.update({ where, data: { schedule: { ...schedule, days: [2] } } });
          assert.ok(startReplyWorker());
          const waitFor = async (state: string) => {
            const deadline = Date.now() + 9000;
            while (Date.now() < deadline && (await saved.getState()) !== state) {
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
            assert.equal(await saved.getState(), state);
          };
          await waitFor("delayed");
          assert.equal(requests.mock.callCount(), 0);
          await prisma.campaign.update({ where, data: { schedule } });
          await saved.promote();
          await waitFor("completed");
        } finally {
          await closeReplyWorker();
          const saved = await queue.getJob(id);
          if (saved?.data.fingerprint === job.fingerprint) await saved.remove();
        }
      } else {
        await runReplyJob(job);
      }
      await runReplyJob(job);
      assert.equal(requests.mock.callCount(), 1);
      assert.equal(messages.length, 1);
      const sent = await simpleParser(messages[0]);
      assert.equal(sent.headers.get("auto-submitted"), "auto-replied");
      assert.equal(sent.inReplyTo, "<incoming@example.org>");
      assert.equal(sent.subject, "Re: Meeting");
      assert.equal(sent.text?.trim(), "Yes, <Tuesday> works.");
      assert.match(String(sent.html), /&lt;Tuesday&gt;/);
      const logs = await prisma.emailLog.findMany({ where: { leadId, type: "AI_REPLY" } });
      assert.equal(logs.length, 1);
      assert.equal(logs[0].messageId, sent.messageId);
      assert.equal(await prisma.emailLog.count({ where: { leadId, type: "SENT" } }), 1);
    },
  );
});
