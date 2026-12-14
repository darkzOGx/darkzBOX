import { trackedRequest } from "@/lib/tracking";

export async function GET(request: Request) {
  const click = await trackedRequest(request, "click");
  if (!click) return new Response(null, { status: 400 });
  return new Response(null, {
    status: 302,
    headers: {
      Location: click.url,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
