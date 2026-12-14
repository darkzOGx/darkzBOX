// Run against a fresh npm run demo. Never capture a signed-in workspace.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const base = "http://127.0.0.1:" + (process.env.PORT || "3000");
const output = new URL("../../docs/images/", import.meta.url);
const browser = await puppeteer.launch(process.env.PUPPETEER_EXECUTABLE_PATH ? {} : { channel: "chrome" });
try {
  const page = await browser.newPage();
  await mkdir(output, { recursive: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + new URL(r.url()).pathname);
  });
  async function visit(path, width = 1440, height = 960) {
    await page.setViewport({ width, height, deviceScaleFactor: 1.5 });
    await page.goto(base + path, { waitUntil: "networkidle2" });
    await page.waitForSelector(".demo-indicator", { timeout: 5000 });
    await page.waitForSelector("main h1");
    assert.ok(!page.url().includes("/login"));
    await page.evaluate(() => document.fonts.ready);
  }
  async function capture(name) {
    await page.waitForNetworkIdle({ idleTime: 400 });
    const viewport = page.viewport();
    if (viewport.width > 1000) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      if (height > viewport.height) await page.setViewport({ ...viewport, height });
    }
    assert.ok(await page.$(".demo-indicator"));
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      name + " overflows",
    );
    assert.deepEqual(errors, []);
    await page.screenshot({ path: fileURLToPath(new URL(name + ".png", output)) });
    console.log("Captured " + name);
  }

  await visit("/", 1440, 1042);
  await page.waitForSelector(".recharts-area-curve");
  await capture("dashboard");
  await visit("/campaigns/founders", 1440, 970);
  await capture("campaign");
  await visit("/campaigns/founders/edit", 1440, 1010);
  await page.click('nav[aria-label="Campaign setup"] button:nth-child(2)');
  await page.waitForSelector('[contenteditable="true"]');
  await capture("sequence");
  await visit("/unibox", 1440, 875);
  await page.waitForSelector('[aria-label="Conversation"] time');
  await page.waitForSelector('[contenteditable="true"]');
  await page.type(
    '[contenteditable="true"]',
    "Absolutely. We’ll share a video link and a recording with everyone who registers.",
  );
  await capture("inbox");
  await visit("/scraper", 1440, 855);
  await capture("discovery");
  await visit("/", 390, 844);
  await capture("mobile-dashboard");
  await visit("/campaigns", 390, 844);
  await capture("mobile-campaigns");
  await visit("/unibox", 390, 844);
  await capture("mobile-inbox");
} finally {
  await browser.close();
}
