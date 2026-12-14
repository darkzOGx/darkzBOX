import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFile, readdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";

// Each test file runs in its own Node process. Never load the developer's .env.
export async function testDatabase({ legacy = false } = {}) {
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1", maxConnections: 8 });
  const migrations = await readdir("prisma/migrations");
  for (const name of migrations.filter((n) => /^20/.test(n)).sort()) {
    if (legacy && !name.startsWith("202601")) continue;
    await db.exec(await readFile("prisma/migrations/" + name + "/migration.sql", "utf8"));
  }
  await server.start();
  const url =
    "postgresql://postgres@" +
    server.getServerConn() +
    "/postgres?connection_limit=1&sslmode=disable&pgbouncer=true";
  process.env.DATABASE_URL = url;
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.WORKERS_ENABLED = "false";
  process.env.TRACKING_ENABLED = "false";
  process.env.DARKZBOX_DEMO = "0";
  return {
    db,
    url,
    close: async () => {
      await server.stop();
      await db.close();
    },
  };
}
