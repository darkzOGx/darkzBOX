import assert from "node:assert/strict";
import test from "node:test";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";
import { testDatabase } from "./helpers/database";

test("Sender runs the full one-time delivery lifecycle with an isolated database and local SMTP", async (t) => {
  const database = await testDatabase();
  const { prisma } = await import("../src/lib/prisma");
  const sender = await import("../src/actions/sender");
  const { runSenderOnce } = await import("../src/worker/sender");
  const messages: Buffer[] = [];
  const smtp = new SMTPServer({
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    disableReverseLookup: true,
    onAuth(auth, _, done) {
      if (auth.username === "local" && auth.password === "test-only") done(null, { user: "local" });
      else done(new Error("Invalid credentials"));
    },
    onRcptTo({ address }, _, done) {
      if (address === "reject@example.com")
        done(Object.assign(new Error("Private detail"), { responseCode: 550 }));
      else done();
    },
    onData(stream, _, done) {
      const chunks: Buffer[] = [];
      stream.on("data", (chunk) => chunks.push(chunk));
      stream.on("end", () => {
        messages.push(Buffer.concat(chunks));
        done();
      });
    },
  });
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => smtp.close(resolve));
    await prisma.$disconnect();
    await database.close();
  });
  const address = smtp.server.address();
  assert.ok(address && typeof address === "object");
  const settings = {
    smtpHost: "127.0.0.1",
    smtpPort: address.port,
    smtpUser: "local",
    smtpPass: "test-only",
    fromName: "Local Mail",
    fromEmail: "sender@example.com",
    useTls: false,
    dailyLimit: 2,
    delayBetween: 30,
  };
  const workspace = await prisma.workspace.create({ data: { name: "Sender tests" } });
  const template = await sender.createSenderTemplate({
    name: "Test",
    subject: "Hi {{firstName}}",
    body: "<p>{{company}} · {{email}}</p>",
  });

  async function draft(...emails: string[]) {
    const group = await sender.createSenderLeadGroup("Group");
    await sender.addLeadsToGroup(
      group.id,
      emails.map((email) => ({ email, firstName: "Alex", company: "A & <B>" })),
    );
    return sender.createSenderCampaign({ name: "Campaign", leadGroupId: group.id, templateId: template.id });
  }

  await t.test(
    "SMTP testing and saving never return the password, and changed connections need a new one",
    async () => {
      await sender.saveSenderConfig(settings);
      const read = await sender.getSenderConfig();
      assert.ok(read?.hasPassword);
      assert.equal("smtpPass" in read, false);
      const stored = await prisma.$queryRaw<{ smtpPass: string }[]>`SELECT "smtpPass" FROM "SenderConfig"`;
      assert.match(stored[0].smtpPass, /^darkzbox:v1:/);
      assert.deepEqual(await sender.testSenderConfig({ ...settings, smtpPass: "" }), { success: true });
      assert.deepEqual(await sender.testSenderConfig({ ...settings, smtpPass: "wrong" }), { success: false });
      await assert.rejects(sender.testSenderConfig({ ...settings, smtpPass: "", smtpUser: "changed" }));
      await assert.rejects(sender.saveSenderConfig({ ...settings, smtpHost: "remote.example.com" }));
      await assert.rejects(sender.saveSenderConfig({ ...settings, delayBetween: -1 }));
      await sender.saveSenderConfig({ ...settings, smtpPass: "" });
      assert.equal(messages.length, 0);
    },
  );

  const at = (seconds: number) => new Date(Date.parse("2026-01-01T23:58:00Z") + seconds * 1000);

  await t.test(
    "start, pause and resume freeze the message and group, and evaluate current exclusions",
    async () => {
      const campaign = await draft(
        "ok@example.com",
        "blocked@example.com",
        "optout@example.com",
        "bounce@example.com",
        "gone@example.com",
      );
      const { id, leadGroupId } = campaign;
      await assert.rejects(sender.startSenderCampaign(id));
      process.env.WORKERS_ENABLED = "true";
      const starts = await Promise.allSettled([
        sender.startSenderCampaign(id),
        sender.startSenderCampaign(id),
      ]);
      assert.equal(starts.filter((r) => r.status === "fulfilled").length, 1);
      await assert.rejects(sender.deleteSenderCampaign(id));
      await sender.pauseSenderCampaign(id);
      await runSenderOnce(at(0));
      assert.equal(messages.length, 0);
      await sender.updateSenderTemplate(template.id, {
        name: "Revised",
        subject: "New",
        body: "<p>New content</p>",
      });
      await sender.addLeadsToGroup(leadGroupId, [{ email: "later@example.com" }]);
      const { leads } = await sender.getSenderLeadGroupLeads(leadGroupId);
      await sender.removeSenderLead(leads.find((row) => row.email === "gone@example.com")!.id);
      await prisma.blockedEmail.create({ data: { workspaceId: workspace.id, email: "Blocked@example.com" } });
      await prisma.campaign.create({
        data: {
          workspaceId: workspace.id,
          name: "Suppression",
          leads: {
            create: [
              { email: "optout@example.com", status: "UNSUBSCRIBED" },
              { email: "bounce@example.com", status: "BOUNCED" },
            ],
          },
        },
      });
      await sender.startSenderCampaign(id);
      process.env.DARKZBOX_DEMO = "1";
      await runSenderOnce(at(0));
      await assert.rejects(sender.saveSenderConfig(settings));
      assert.deepEqual((await sender.getSenderCampaignStatus(id))?.logs, []);
      process.env.DARKZBOX_DEMO = "0";
      await Promise.all([runSenderOnce(at(0)), runSenderOnce(at(0))]);
      for (let i = 0; i < 5; i++) await runSenderOnce(at(0));

      const result = await sender.getSenderCampaignStatus(id);
      assert.equal(result?.status, "COMPLETED");
      assert.equal(result.totalLeads, 5);
      assert.equal(result.sentCount, 1);
      assert.equal(result.failedCount, 0);
      assert.equal(result.skippedCount, 4);
      assert.deepEqual(Object.fromEntries(result.logs.map((log) => [log.email, log.error])), {
        "ok@example.com": null,
        "blocked@example.com": "Blocked",
        "optout@example.com": "Unsubscribed",
        "bounce@example.com": "Bounced",
        "gone@example.com": "Removed from group",
      });
      assert.equal(messages.length, 1);
      const parsed = await simpleParser(messages[0]);
      assert.equal(parsed.subject, "Hi Alex");
      assert.equal(parsed.html, "<p>A &amp; &lt;B&gt; · ok@example.com</p>");
      await assert.rejects(sender.startSenderCampaign(id));
      await sender.deleteSenderCampaign(id);
    },
  );

  await t.test(
    "the attempt budget and delay survive campaign deletion and reset on the next UTC day",
    async () => {
      const first = await draft("first@example.com");
      const second = await draft("second@example.com");
      await sender.startSenderCampaign(first.id);
      await sender.startSenderCampaign(second.id);
      await runSenderOnce(at(29));
      assert.equal(messages.length, 1);
      await Promise.all([runSenderOnce(at(30)), runSenderOnce(at(30))]);
      assert.equal(messages.length, 2);
      await runSenderOnce(at(119));
      assert.equal(messages.length, 2);
      await runSenderOnce(at(120));
      assert.equal(messages.length, 3);
      for (const { id } of [first, second])
        assert.equal((await sender.getSenderCampaignStatus(id))?.status, "COMPLETED");
    },
  );

  await t.test("rejects become terminal failures without retaining provider diagnostics", async () => {
    const { id } = await draft("reject@example.com");
    await sender.startSenderCampaign(id);
    await runSenderOnce(at(150));
    const result = await sender.getSenderCampaignStatus(id);
    assert.equal(result?.status, "FAILED");
    assert.equal(result.failedCount, 1);
    assert.equal(result.logs[0].error, "SMTP rejected the message (550).");
    assert.equal(messages.length, 3);
    assert.equal((await prisma.senderConfig.findFirstOrThrow()).attemptedToday, 2);
  });

  await t.test("a crash between SMTP acceptance and finalization never replays the attempt", async () => {
    const { id } = await draft("uncertain@example.com");
    await sender.startSenderCampaign(id);
    let interrupt = true;
    prisma.$use(async (params, next) => {
      if (
        interrupt &&
        params.model === "SenderLog" &&
        params.action === "updateMany" &&
        params.args.data.status === "SENT"
      ) {
        interrupt = false;
        throw new Error("simulated worker crash");
      }
      return next(params);
    });
    const nextDay = 86400 + 120;
    await assert.rejects(runSenderOnce(at(nextDay)), /simulated worker crash/);
    assert.equal(messages.length, 4);
    await sender.pauseSenderCampaign(id);
    await assert.rejects(sender.deleteSenderCampaign(id));
    await runSenderOnce(at(nextDay + 30));
    assert.equal((await sender.getSenderCampaignStatus(id))?.logs[0].status, "IN_FLIGHT");
    await runSenderOnce(at(nextDay + 600));
    await runSenderOnce(at(nextDay + 601));
    const result = await sender.getSenderCampaignStatus(id);
    assert.equal(result?.status, "FAILED");
    assert.equal(result.failedCount, 1);
    assert.match(result.lastError ?? "", /acceptance unknown/);
    assert.equal(messages.length, 4);
  });

  await t.test("pausing between recipients stops delivery until resume and rechecks new blocks", async () => {
    const { id } = await draft("alice@example.com", "brook@example.com");
    const start = 2 * 86400 + 120;
    await sender.startSenderCampaign(id);
    await runSenderOnce(at(start));
    await sender.pauseSenderCampaign(id);
    await runSenderOnce(at(start + 31));
    assert.equal(messages.length, 5);
    const remaining = await prisma.senderLog.findFirstOrThrow({
      where: { campaignId: id, status: "PENDING" },
    });
    await prisma.blockedEmail.create({ data: { workspaceId: workspace.id, email: remaining.email } });
    await sender.startSenderCampaign(id);
    await runSenderOnce(at(start + 32));
    const result = await sender.getSenderCampaignStatus(id);
    assert.equal(result?.status, "COMPLETED");
    assert.equal(result.sentCount, 1);
    assert.equal(result.skippedCount, 1);
    assert.equal(result.logs[0].error, "Blocked");
    assert.equal(messages.length, 5);
  });

  await t.test("an unverified legacy run cannot silently resume or send", async () => {
    const { id } = await draft("legacy@example.com");
    await prisma.senderCampaign.update({ where: { id }, data: { status: "RUNNING", startedAt: at(0) } });
    await runSenderOnce(at(3 * 86400));
    assert.equal((await sender.getSenderCampaignStatus(id))?.status, "FAILED");
    await assert.rejects(sender.startSenderCampaign(id));
    assert.equal(messages.length, 5);
  });
});
