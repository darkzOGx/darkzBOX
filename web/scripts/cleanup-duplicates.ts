// Report likely duplicates only. Shared snippets and missing IDs are not
// reliable evidence that two messages are the same.
import { prisma } from "../src/lib/prisma";

async function report() {
  const groups = await prisma.emailLog.groupBy({
    by: ["emailAccountId", "messageId", "leadId"],
    where: { type: "REPLIED", messageId: { not: null } },
    having: { id: { _count: { gt: 1 } } },
    _count: { id: true },
  });
  console.log("Potential duplicate groups:", groups.length);
  console.log("No messages changed. Review message IDs within each mailbox before removing any mail.");
}

report()
  .catch(() => {
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
