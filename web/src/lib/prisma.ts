import { PrismaClient } from "@prisma/client";
import { credentialMiddleware } from "./secrets";

const globalForPrisma = globalThis as typeof globalThis & { darkzboxPrisma?: PrismaClient };

function createClient() {
  const client = new PrismaClient({ errorFormat: "minimal" });
  client.$use(credentialMiddleware);
  return client;
}

export const prisma = (globalForPrisma.darkzboxPrisma ??= createClient());
export default prisma;
