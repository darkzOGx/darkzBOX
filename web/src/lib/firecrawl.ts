export interface ScraperResult {
  platform: "tiktok" | "instagram";
  username: string;
  url: string;
  email?: string | null;
  title?: string;
  description?: string;
}

export interface DorkSearchResponse {
  success: boolean;
  data: ScraperResult[];
  error?: string;
  totalFound: number;
  queryUsed?: string;
}

type Platform = ScraperResult["platform"];

export function searchError(error: string): DorkSearchResponse {
  return { success: false, data: [], error, totalFound: 0 };
}

const ignoredInstagramNames = new Set([
  "p",
  "reel",
  "reels",
  "explore",
  "tags",
  "stories",
  "legal",
  "about",
  "help",
  "terms",
]);

// Only accept links on the selected platform. Ignore lookalike URLs and redirects.
export function profileUsername(url: string, platform: Platform) {
  if (typeof url !== "string" || url.length > 2048 || !URL.canParse(url)) return;
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return;
  if (parsed.hostname !== platform + ".com" && parsed.hostname !== "www." + platform + ".com") return;
  const pattern = platform === "tiktok" ? /^\/@([\w.]+)(?:\/|$)/ : /^\/([\w.]+)(?:\/|$)/;
  const name = parsed.pathname.match(pattern)?.[1].replace(/\.$/, "");
  if (!name || (platform === "instagram" && ignoredInstagramNames.has(name.toLowerCase()))) return;
  return name;
}

export function extractEmail(text: string) {
  return text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] ?? null;
}

export class FirecrawlClient {
  private apiKey: string;

  constructor(apiKey?: string) {
    this.apiKey = apiKey?.trim() || process.env.FIRECRAWL_API_KEY?.trim() || "";
  }

  async runDorkSearch(query: string, platform: Platform = "instagram"): Promise<DorkSearchResponse> {
    if (!this.apiKey) return searchError("Enter a Firecrawl API key or configure one on the server.");
    try {
      const response = await fetch("https://api.firecrawl.dev/v2/search", {
        method: "POST",
        headers: { Authorization: "Bearer " + this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          limit: 20,
          country: "US",
          sources: [{ type: "web" }],
          timeout: 25_000,
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429)
          return searchError("Firecrawl rate limit reached. Wait before trying again.");
        if (response.status === 401 || response.status === 403)
          return searchError("Check your Firecrawl API key and permissions.");
        if (response.status === 402) return searchError("Check your Firecrawl credit balance.");
        return searchError("Firecrawl could not complete the search (HTTP " + response.status + ").");
      }
      const payload = await response.json();
      if (payload?.success !== true || !Array.isArray(payload.data?.web)) {
        return searchError("Firecrawl returned an unexpected search response.");
      }
      const seen = new Set<string>();
      const data: ScraperResult[] = [];
      for (const item of payload.data.web.slice(0, 20)) {
        const username = profileUsername(item?.url, platform);
        if (!username || seen.has(username.toLowerCase())) continue;
        seen.add(username.toLowerCase());
        const title = typeof item.title === "string" ? item.title.slice(0, 512) : "";
        const description = typeof item.description === "string" ? item.description.slice(0, 2048) : "";
        data.push({
          platform,
          username,
          url: item.url,
          email: extractEmail(title + " " + description),
          title,
          description,
        });
      }
      return { success: true, data, totalFound: data.length };
    } catch {
      return searchError("Firecrawl did not return a usable response. Check your connection and try later.");
    }
  }
}
