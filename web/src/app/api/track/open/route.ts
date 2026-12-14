import { trackedRequest } from "@/lib/tracking";

export async function GET(request: Request) {
  if (!(await trackedRequest(request, "open"))) return new Response(null, { status: 400 });
  const pixel = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  return new Response(pixel, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store" } });
}
