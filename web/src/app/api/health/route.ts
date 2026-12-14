import Redis from "ioredis";
import { prisma } from "@/lib/prisma";
import { redisConnection } from "@/lib/queues";
import { dataKey } from "@/lib/secrets";
import { demo } from "@/lib/demo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!demo) {
      dataKey();
      if (
        !process.env.NEXTAUTH_URL ||
        !process.env.NEXTAUTH_SECRET ||
        !process.env.ADMIN_USERNAME ||
        !process.env.ADMIN_PASSWORD
      )
        throw new Error("Missing configuration");
    }
    if ((await prisma.workspace.count()) !== 1) throw new Error("Workspace unavailable");
    await prisma.emailLog.findFirst({ select: { deliveryKey: true, importKey: true } });
    if (!demo && process.env.WORKERS_ENABLED === "true") {
      const client = new Redis({
        ...redisConnection(),
        maxRetriesPerRequest: 0,
        retryStrategy: () => null,
        commandTimeout: 3000,
      });
      client.on("error", () => {});
      try {
        await client.ping();
      } finally {
        client.disconnect();
      }
    }
    return new Response("ok", { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response("unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
