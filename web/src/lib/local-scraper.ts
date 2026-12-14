import puppeteer, { type Browser } from "puppeteer";
import { SocialClassifier } from "./classifier";
import {
  extractEmail,
  profileUsername,
  searchError,
  type ScraperResult,
  type DorkSearchResponse,
} from "./firecrawl";

function parseCount(value: string) {
  const number = parseFloat(value.replace(/,/g, ""));
  if (!Number.isFinite(number)) return 0;
  return number * (/k$/i.test(value) ? 1000 : /m$/i.test(value) ? 1_000_000 : 1);
}

export async function runLocalScraper(
  query: string,
  platform: ScraperResult["platform"],
): Promise<DorkSearchResponse> {
  let browser: Browser | undefined;
  try {
    browser = await puppeteer.launch({
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      timeout: 20_000,
      protocolTimeout: 30_000,
    });

    const page = await browser.newPage();
    const response = await page.goto(
      "https://www.google.com/search?q=" + encodeURIComponent(query) + "&hl=en&num=20",
      {
        waitUntil: "domcontentloaded",
        timeout: 25_000,
      },
    );
    if (response?.status() === 429)
      return searchError("Search rate limit reached. Wait before trying again.");
    const finalUrl = new URL(page.url());
    if (!response?.ok() || finalUrl.origin !== "https://www.google.com" || finalUrl.pathname !== "/search") {
      return searchError("The search provider denied access or requires confirmation. Search stopped.");
    }

    const rawResults = await page.evaluate(() => {
      const items: { url: string; title: string; description: string }[] = [];
      for (const div of document.querySelectorAll<HTMLElement>("div.g")) {
        const link = div.querySelector("a");
        if (link?.href) {
          items.push({
            url: link.href,
            title: div.querySelector("h3")?.innerText.slice(0, 512) || "",
            description: div.innerText.slice(0, 2048),
          });
        }
        if (items.length === 20) break;
      }
      return items;
    });
    if (!rawResults.length) {
      return searchError(
        "No readable results from the local browser. The search provider may require confirmation.",
      );
    }

    const seen = new Set<string>();
    const data: ScraperResult[] = [];
    for (const { url, title, description } of rawResults) {
      const username = profileUsername(url, platform);
      if (!username || seen.has(username.toLowerCase())) continue;
      seen.add(username.toLowerCase());
      const followers = description.match(/([\d.,]+[KkMm]?)\s*Followers/i);
      const classification = SocialClassifier.classify({
        username,
        stats: { followerCount: followers ? parseCount(followers[1]) : undefined },
        signature: description,
        nickname: title,
      });
      if (classification.isQualified) {
        data.push({
          platform,
          username,
          url,
          email: extractEmail(description),
          title,
          description: description.slice(0, 150),
        });
      }
    }
    return { success: true, data, totalFound: data.length };
  } catch {
    return searchError("Local search failed. Check the server’s browser installation and network access.");
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        browser.process()?.kill();
      }
    }
  }
}
