// Real Next production server, Prisma migrations, BullMQ, SMTP, IMAP and Chrome.
// Both external test services must be disposable and bound to loopback.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import Redis from "ioredis";
import { simpleParser } from "mailparser";
import puppeteer from "puppeteer";
import { checkSender } from "../tests/helpers/sender-browser";
import { localMailbox } from "../tests/helpers/mailbox";

async function expectSoon(description: string, check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await sleep(200);
  }
  throw new Error("Timed out waiting for " + description);
}

async function main() {
  const port = Number(process.env.TEST_REDIS_PORT);
  const url = new URL(process.env.TEST_POSTGRES_URL ?? "about:blank");
  if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !Number.isInteger(port) || port < 1)
    throw new Error("Set TEST_POSTGRES_URL and TEST_REDIS_PORT for disposable services on 127.0.0.1.");
  const schema = "test_" + randomBytes(10).toString("hex");
  url.search = "?schema=" + schema;
  const redis = new Redis({ host: "127.0.0.1", port, db: 15, retryStrategy: () => null });
  try {
    const keys = await redis.keys("*");
    const metadata = /^bull:(campaign-email-queue|reply-guy-queue):(meta|id|events|stalled-check)$/;
    assert.ok(
      keys.every((k) => metadata.test(k)),
      "Use an empty disposable Redis DB 15.",
    );
  } finally {
    redis.disconnect();
  }
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const httpPort = (socket.address() as AddressInfo).port;
  socket.close();
  const origin = "http://127.0.0.1:" + httpPort;
  const env = {
    ...process.env,
    NODE_ENV: "production" as const,
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: url.href,
    NEXTAUTH_URL: origin,
    NEXTAUTH_SECRET: randomBytes(32).toString("hex"),
    ADMIN_USERNAME: "local-test",
    ADMIN_PASSWORD: randomBytes(24).toString("hex"),
    DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    WORKERS_ENABLED: "true",
    TRACKING_ENABLED: "true",
    DARKZBOX_DEMO: "0",
    REDIS_HOST: "127.0.0.1",
    REDIS_PORT: String(port),
    REDIS_DB: "15",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    FIRECRAWL_API_KEY: "",
    ANTHROPIC_API_KEY: "",
  };
  const db = new PrismaClient({ datasourceUrl: url.href });
  const mail = await localMailbox();
  let child: ReturnType<typeof spawn> | undefined;
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
  try {
    const run = (...args: string[]) => execFileSync(process.execPath, args, { env, stdio: "inherit" });
    run(require.resolve("prisma"), "migrate", "deploy");
    run(
      require.resolve("prisma"),
      "migrate",
      "diff",
      "--from-schema-datasource",
      "prisma/schema.prisma",
      "--to-schema-datamodel",
      "prisma/schema.prisma",
      "--exit-code",
    );
    for (let i = 0; i < 2; i++) run(require.resolve("tsx/cli"), "prisma/seed.ts");
    assert.equal(await db.workspace.count(), 1);
    function startServer() {
      return spawn(
        process.execPath,
        [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(httpPort)],
        { env, stdio: "inherit" },
      );
    }
    child = startServer();
    await expectSoon("production readiness", () =>
      fetch(origin + "/api/health")
        .then((r) => r.ok)
        .catch(() => false),
    );
    assert.equal((await fetch(origin + "/login", { method: "POST", redirect: "manual" })).status, 401);
    assert.equal(
      (await fetch(origin + "/api/track/click?url=https://example.org", { redirect: "manual" })).status,
      400,
    );

    browser = await puppeteer.launch({
      ...(process.env.PUPPETEER_EXECUTABLE_PATH ? {} : { channel: "chrome" as const }),
      headless: true,
      defaultViewport: { width: 1440, height: 1000 },
    });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.setDefaultTimeout(12_000);
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const allowed = req.url().startsWith(origin + "/") || /^(data|blob):/.test(req.url());
      void (allowed ? req.continue() : req.abort());
    });
    const go = (path: string) => page.goto(origin + path, { waitUntil: "networkidle2" });
    async function click(text: string) {
      await page.waitForFunction(
        (label) => {
          const button = Array.from(document.querySelectorAll("button")).find(
            (b) => b.innerText.trim() === label && !b.disabled,
          );
          if (!button) return false;
          button.click();
          return true;
        },
        {},
        text,
      );
    }
    const see = (text: string) => page.waitForFunction((t) => document.body.innerText.includes(t), {}, text);
    try {
      await go("/settings");
      assert.equal(new URL(page.url()).pathname, "/login");
      await page.type('[name="username"]', env.ADMIN_USERNAME);
      await page.type('[name="password"]', env.ADMIN_PASSWORD);
      await page.click('button[type="submit"]');
      await see("Add mailbox");
      await click("Add mailbox");
      for (const [name, value] of Object.entries(mail.account)) {
        await page.locator('dialog [name="' + name + '"]').fill(String(value));
      }
      await page.type('dialog [name="name"]', "Test Mailbox");
      await click("Save mailbox");
      await see(mail.account.email);
      const account = await db.emailAccount.findFirstOrThrow();
      assert.match(account.smtpPass, /^darkzbox:v1:/);
      assert.ok(!(await page.content()).includes(account.smtpPass));
      console.log("Passed admin login, SMTP and IMAP verification, encrypted mailbox storage.");

      await go("/campaigns/new");
      await page.type('input[placeholder^="e.g."]', "Loopback integration");
      await page.type('textarea[placeholder^="avery"]', "reader@example.org, Avery, Test, Orbit");
      await click("Continue");
      await page.locator('input[placeholder="Write a subject line"]').fill("Welcome {{firstName}}");
      await page.locator('[contenteditable="true"]').click();
      await page.keyboard.type("Hello {{firstName}}, see https://example.org/guide ");
      await click("Continue");
      await page.waitForSelector('input[type="time"]');
      await page.evaluate(() => {
        const inputs = document.querySelectorAll<HTMLInputElement>('input[type="time"]');
        inputs.forEach((field, index) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
            field,
            index ? "23:59" : "00:00",
          );
          field.dispatchEvent(new Event("input", { bubbles: true }));
        });
      });
      await click("Sat");
      await click("Sun");
      if (new Date().toISOString().slice(11, 16) === "23:59") await page.select("select", "America/New_York");
      await click("Save draft");
      await see("Start campaign");
      await click("Start campaign");
      await page.click("dialog footer button.primary");
      await see("Pause campaign");
      await expectSoon("campaign delivery", () => mail.delivered.length === 1);
      await expectSoon(
        "committed sent log",
        async () => !!(await db.emailLog.count({ where: { type: "SENT" } })),
      );
      const original = await simpleParser(mail.delivered[0]);
      assert.equal(original.subject, "Welcome Avery");
      assert.ok(original.html && original.html.includes("Hello Avery"));
      const urls = [...original.html.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) =>
        match[1].replaceAll("&amp;", "&"),
      );
      const clickUrl = urls.find((value) => value.startsWith(origin + "/api/track/click"))!;
      const openUrl = urls.find((value) => value.startsWith(origin + "/api/track/open"))!;
      assert.ok(clickUrl && openUrl, "Missing signed tracking links");
      const edited = new URL(clickUrl);
      edited.searchParams.set("url", "https://example.org/changed");
      assert.equal((await fetch(edited, { redirect: "manual" })).status, 400);
      for (let i = 0; i < 2; i++) {
        const redirect = await fetch(clickUrl, { redirect: "manual" });
        assert.equal(redirect.headers.get("location"), "https://example.org/guide");
        assert.equal((await fetch(openUrl)).headers.get("content-type"), "image/gif");
      }
      assert.equal(await db.emailLog.count({ where: { type: { in: ["CLICKED", "OPENED"] } } }), 2);
      console.log("Passed campaign editor, start, BullMQ scheduling, SMTP and signed public tracking.");

      mail.inbox.push(
        [
          "From: Avery <reader@example.org>",
          "To: admin@example.org",
          "Subject: Re: Welcome Avery",
          "Message-ID: <loopback-reply@example.org>",
          "In-Reply-To: " + original.messageId,
          "Date: " + new Date(Date.now() + 1000).toUTCString(),
          "",
          "Can you send the next page?",
        ].join("\r\n"),
      );
      await go("/unibox");
      await page.click('button[aria-label="Sync inbox"]');
      await see("Can you send the next page?");
      await page.locator('[contenteditable="true"]').click();
      await page.keyboard.type("Yes, here it is.");
      await click("Send reply");
      await expectSoon("threaded reply", () => mail.delivered.length === 2);
      assert.equal((await simpleParser(mail.delivered[1])).inReplyTo, "<loopback-reply@example.org>");
      await expectSoon(
        "reply saved",
        async () => (await db.emailLog.count({ where: { type: "SENT" } })) === 2,
      );
      await go("/unibox");
      await see("Yes, here it is.");
      assert.equal(await db.emailLog.count({ where: { type: "REPLIED" } }), 1);
      assert.equal((await db.lead.findFirstOrThrow()).status, "REPLIED");

      console.log("Passed inbox sync, persisted conversation, threaded reply and duplicate checks.");
      await checkSender(page, origin, mail);
      await go("/analytics");
      await see("Loopback integration");
      const csv = await page.evaluate(async () => (await fetch("/leads/export")).text());
      assert.ok(csv.includes("reader@example.org"));
      await go("/reply-guy");
      await see("Reply Guy");
      await go("/scraper");
      await see("Social discovery");
      assert.deepEqual(errors, []);

      // Simulate a process restart with a due lead in Postgres and no Redis job.
      child.kill();
      await once(child, "exit");
      const { campaignId } = await db.lead.findFirstOrThrow();
      const due = await db.lead.create({
        data: {
          campaignId,
          email: "recovered@example.org",
          firstName: "Restart",
          nextScheduledAt: new Date(0),
        },
      });
      child = startServer();
      await expectSoon(
        "recovered delivery after process restart",
        async () => !!(await db.emailLog.count({ where: { leadId: due.id, type: "SENT" } })),
      );
      assert.equal(mail.delivered.length, 4);
      assert.equal((await simpleParser(mail.delivered[3])).subject, "Welcome Restart");
      await go("/campaigns/" + campaignId);
      await see("Pause campaign");
      console.log("Passed analytics, CSV, provider pages and recovery of due mail after restart.");
      assert.deepEqual(errors, []);
    } catch (error) {
      console.error(
        "Browser step failed at",
        new URL(page.url()).pathname,
        errors,
        await page.evaluate(() => document.body.innerText.slice(-700)).catch(() => ""),
      );
      throw error;
    }
  } finally {
    await browser?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit");
    }
    await mail.close();
    // Only the freshly generated test schema is removed.
    await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
