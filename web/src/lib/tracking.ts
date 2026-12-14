import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "./prisma";

type Kind = "open" | "click";

export function trackingOrigin() {
  const origin = new URL(process.env.NEXTAUTH_URL || "");
  if (
    (origin.protocol !== "https:" &&
      !(origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))) ||
    origin.username ||
    origin.password ||
    !process.env.NEXTAUTH_SECRET
  )
    throw new Error("Tracking requires a public HTTPS origin and a signing secret.");
  return origin.origin;
}

function signature(kind: Kind, id: string, url: string) {
  return createHmac("sha256", process.env.NEXTAUTH_SECRET!)
    .update(JSON.stringify(["tracking-v1", kind, id, url]))
    .digest("base64url");
}

function destination(raw: string) {
  try {
    const url = new URL(raw);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password && raw.length <= 2048)
      return url.href;
  } catch {
    /* Leave malformed links unchanged. */
  }
}

export function injectTracking(html: string, id: string) {
  if (process.env.TRACKING_ENABLED !== "true" || process.env.DARKZBOX_DEMO === "1") return html;
  const origin = trackingOrigin();
  function link(kind: Kind, url = "") {
    const params = new URLSearchParams({ id, sig: signature(kind, id, url) });
    if (url) params.set("url", url);
    return origin + "/api/track/" + kind + "?" + params.toString().replaceAll("&", "&amp;");
  }
  const wrapped = html.replace(
    /(<a\b[^>]*?\shref\s*=\s*)(["'])(https?:\/\/[^"'<>]+)\2/gi,
    (match, prefix, quote, raw) => {
      const target = destination(raw.replaceAll("&amp;", "&"));
      return target ? prefix + quote + link("click", target) + quote : match;
    },
  );
  const pixel = '<img src="' + link("open") + '" alt="" width="1" height="1" />';
  return /<\/body>/i.test(wrapped) ? wrapped.replace(/<\/body>/i, pixel + "</body>") : wrapped + pixel;
}

export async function trackedRequest(request: Request, kind: Kind) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const url = params.get("url") || "";
  const sig = Buffer.from(params.get("sig") || "");
  if (!id || !process.env.NEXTAUTH_SECRET || (kind === "click" && destination(url) !== url)) return null;
  const expected = Buffer.from(signature(kind, id, url));
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return null;
  if (
    request.method === "GET" &&
    process.env.TRACKING_ENABLED === "true" &&
    process.env.DARKZBOX_DEMO !== "1"
  ) {
    try {
      const context = await prisma.emailLog.findFirst({
        where: { id, type: { in: ["SENT", "AI_REPLY"] } },
        select: { campaignId: true, leadId: true, emailAccountId: true, variantId: true },
      });
      if (context)
        await prisma.emailLog.createMany({
          data: [
            {
              ...context,
              type: kind === "open" ? "OPENED" : "CLICKED",
              deliveryKey: "track:" + expected.toString(),
              bodySnippet: url ? new URL(url).hostname : null,
            },
          ],
          skipDuplicates: true,
        });
    } catch {
      // A signed destination remains usable during a database outage.
      console.error("[Tracking] Event storage unavailable.");
    }
  }
  return { url };
}
