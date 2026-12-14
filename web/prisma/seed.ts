import { PrismaClient } from "@prisma/client";
import { dataKey, decryptField, encryptField, envelope, protectedFields } from "../src/lib/secrets";

// Raw client is intentional here. The app refuses to read legacy cleartext.
const prisma = new PrismaClient({ errorFormat: "minimal" });

async function main() {
  dataKey();
  await prisma.$transaction(
    async (tx) => {
      const count = await tx.workspace.count();
      if (count > 1) throw new Error("This installation supports a single workspace.");
      if (!count) await tx.workspace.create({ data: { name: "My workspace" } });

      for (const [model, fields] of Object.entries(protectedFields)) {
        // Identifiers come exclusively from the static field list in secrets.ts.
        const columns = fields.map((field) => '"' + field + '"').join(", ");
        const rows = await tx.$queryRawUnsafe<Record<string, string>[]>(
          "SELECT id, " + columns + ' FROM "' + model + '" FOR UPDATE',
        );
        for (const row of rows) {
          for (const field of fields) {
            const value = row[field];
            if (!value) continue;
            const context = model + "." + field;
            if (value.startsWith(envelope)) decryptField(context, value);
            else
              await tx.$executeRawUnsafe(
                'UPDATE "' + model + '" SET "' + field + '" = $1 WHERE id = $2',
                encryptField(context, value),
                row.id,
              );
          }
        }
      }
    },
    { timeout: 60_000 },
  );
  console.log("Workspace ready. Stored credentials verified.");
}

main()
  .catch(() => {
    console.error(
      "Setup failed. Verify schema, workspace count and original DATA_ENCRYPTION_KEY. No seed changes committed.",
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
