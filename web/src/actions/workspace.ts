"use server";

import { prisma } from "@/lib/prisma";
import { leadWhere } from "@/app/leads/query";

export async function findInWorkspace(term: string) {
  const q = term.trim().slice(0, 150);
  const workspace = q ? await prisma.workspace.findFirst({ select: { id: true } }) : null;
  if (!workspace) return [];
  const [campaigns, leads] = await Promise.all([
    prisma.campaign.findMany({
      where: { workspaceId: workspace.id, name: { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } },
      select: { name: true, id: true },
      take: 4,
      orderBy: { updatedAt: "desc" },
    }),
    prisma.lead.findMany({
      where: leadWhere(workspace.id, q),
      take: 5,
      orderBy: { updatedAt: "desc" },
      select: {
        firstName: true,
        lastName: true,
        email: true,
        id: true,
        logs: { where: { type: "REPLIED" }, take: 1, select: { id: true } },
      },
    }),
  ]);
  return [
    ...campaigns.map((c) => ({ label: c.name, hint: "Campaign", href: "/campaigns/" + c.id })),
    ...leads.map((l) => ({
      label: [l.firstName, l.lastName].filter(Boolean).join(" ") || l.email,
      hint: l.email,
      href: l.logs.length ? "/unibox?lead=" + l.id : "/leads?q=" + encodeURIComponent(l.email),
    })),
  ];
}

export async function unreadThreads() {
  const rows = await prisma.$queryRaw<{ id: string; name: string; subject: string | null; total: bigint }[]>`
    WITH replies AS (
      SELECT DISTINCT ON ("leadId") "leadId",subject,"sentAt"
      FROM "EmailLog" WHERE type = 'REPLIED' AND "leadId" IS NOT NULL
      ORDER BY "leadId","sentAt" DESC
    )
    SELECT l.id, COALESCE(NULLIF(TRIM(CONCAT_WS(' ',l."firstName",l."lastName")), ''), l.email) AS name,
      r.subject, COUNT(*) OVER () AS total
    FROM replies r JOIN "Lead" l ON r."leadId"=l.id
    WHERE l."lastReadAt" IS NULL OR r."sentAt">l."lastReadAt"
    ORDER BY r."sentAt" DESC LIMIT 6`;
  return {
    count: Number(rows[0]?.total || 0),
    threads: rows.map(({ id, name, subject }) => ({ id, name, subject })),
  };
}
