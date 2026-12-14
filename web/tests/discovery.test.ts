import assert from "node:assert/strict";
import test from "node:test";
import puppeteer, { type Browser } from "puppeteer";
import { FirecrawlClient } from "@/lib/firecrawl";
import { runLocalScraper } from "@/lib/local-scraper";
import { testDatabase } from "./helpers/database";

const profile = {
  platform: "instagram" as const,
  username: "sample",
  url: "https://www.instagram.com/sample/",
  title: "Sample",
  description: "Contact SAMPLE@example.org",
  email: "SAMPLE@example.org",
};

test("Firecrawl v2 uses web results only, validates profile links and never retries on rate limits", async (t) => {
  process.env.FIRECRAWL_API_KEY = "";
  const replies = [
    Response.json({
      success: true,
      data: {
        web: [
          null,
          { url: 42 },
          { url: "https://example.org/instagram.com/other" },
          { url: "https://notinstagram.com/other" },
          { url: "https://instagram.com/reels/" },
          profile,
          { url: "https://instagram.com/Sample" },
        ],
      },
    }),
    Response.json({ success: true, data: [] }),
    new Response("provider-private-error", { status: 429 }),
    new Response("provider-private-error", { status: 401 }),
    new Response("invalid JSON"),
  ];
  const requests = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.firecrawl.dev/v2/search");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-key");
    assert.deepEqual(JSON.parse(String(init.body)), {
      query: "fixture",
      sources: [{ type: "web" }],
      country: "US",
      limit: 20,
      timeout: 25000,
    });
    assert.ok(init.signal);
    return replies.shift();
  });
  const missing = await new FirecrawlClient().runDorkSearch("fixture");
  assert.equal(missing.success, false);
  assert.equal(requests.mock.callCount(), 0);
  process.env.FIRECRAWL_API_KEY = " fixture-key ";
  const client = new FirecrawlClient();
  assert.deepEqual(await client.runDorkSearch("fixture"), { success: true, data: [profile], totalFound: 1 });
  for (const pattern of [/unexpected/, /rate limit/, /API key/, /usable response/]) {
    const failed = await client.runDorkSearch("fixture");
    assert.equal(failed.success, false);
    assert.match(failed.error!, pattern);
    assert.doesNotMatch(failed.error!, /provider-private-error|fixture-key/);
  }
  assert.equal(requests.mock.callCount(), 5);
});

test("local browser stops on rate limits, consent screens or connection failures and always closes", async (t) => {
  let closes = 0;
  let status = 429;
  const browser = {
    newPage: async () => ({
      goto: async () => {
        if (!status) throw new Error("internal path");
        return { status: () => status, ok: () => status === 200 };
      },
      url: () => "https://consent.google.com/",
    }),
    close: async () => {
      closes++;
    },
  };
  t.mock.method(puppeteer, "launch", async () => browser as unknown as Browser);
  assert.match((await runLocalScraper("fixture", "tiktok")).error!, /rate limit/);
  status = 200;
  assert.match((await runLocalScraper("fixture", "tiktok")).error!, /confirmation/);
  status = 0;
  assert.doesNotMatch((await runLocalScraper("fixture", "tiktok")).error!, /internal path/);
  assert.equal(closes, 3);
});

test("Discovery server actions reject invalid providers and import only eligible, approved draft contacts", async (t) => {
  const db = await testDatabase();
  const { prisma } = await import("@/lib/prisma");
  t.after(async () => {
    await prisma.$disconnect();
    await db.close();
  });
  const { importLeadsAction, runScraperAction } = await import("@/actions/scraper");
  const form = new FormData();
  form.set("platform", "instagram");
  form.set("provider", "invalid");
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ success: true, data: { web: [profile] } }),
  );
  assert.equal((await runScraperAction(form)).success, false);
  form.set("provider", "firecrawl");
  form.set("apiKey", "fixture-key");
  process.env.DARKZBOX_DEMO = "1";
  assert.equal((await runScraperAction(form)).success, false);
  process.env.DARKZBOX_DEMO = "0";
  assert.equal(fetch.mock.callCount(), 0);
  const search = await runScraperAction(form);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(search.data, [profile]);
  assert.ok(search.queryUsed);

  const { id: workspaceId } = await prisma.workspace.create({ data: { name: "Fixture" } });
  const draft = await prisma.campaign.create({ data: { workspaceId, name: "Draft" } });
  const active = await prisma.campaign.create({ data: { workspaceId, name: "Running", status: "ACTIVE" } });
  await prisma.blockedEmail.create({ data: { workspaceId, email: "blocked@example.org" } });
  await prisma.lead.create({
    data: { campaignId: active.id, email: "bye@example.org", status: "UNSUBSCRIBED" },
  });
  assert.equal((await importLeadsAction(search.data, draft.id, false)).success, false);
  assert.equal((await importLeadsAction(search.data, active.id, true)).success, false);
  const result = await importLeadsAction(
    [
      profile,
      profile,
      { ...profile, email: "blocked@example.org" },
      { ...profile, email: "bye@example.org" },
      { ...profile, url: "https://invalid.example.org/", email: "spoof@example.org" },
    ],
    draft.id,
    true,
  );
  assert.deepEqual(result, { success: true, imported: 1, failed: 4 });
  assert.deepEqual(await importLeadsAction(search.data, draft.id, true), {
    success: true,
    imported: 0,
    failed: 1,
  });
  const lead = await prisma.lead.findFirstOrThrow({ where: { campaignId: draft.id } });
  assert.equal(lead.email, "sample@example.org");
  assert.equal(lead.status, "PENDING");
  assert.equal((lead.variables as { profileUrl: string }).profileUrl, profile.url);
});
