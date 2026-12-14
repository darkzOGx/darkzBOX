import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { emptyCounts, reportPeriod, timeline, type Counts } from "./period";
import { getActivityLogs } from "@/actions/activity";

type Bucket = Counts & { current: boolean; date: string | null; campaign: string | null; kind: number };
export type ReportParams = Promise<{ range?: string; campaign?: string }>;

export async function getReport(params: ReportParams, analytics = false) {
  const { range, campaign } = await params;
  const { start, end, previous, days } = reportPeriod(range);
  const campaigns = await prisma.campaign.findMany({
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: "desc" },
  });
  const filter = analytics ? campaigns.find((c) => c.id === campaign)?.id : undefined;
  const timeFormat = days ? "YYYY-MM-DD" : "YYYY-MM-01";

  // Each grouping has its own distinct set of contacted lead IDs. Never sum
  // daily unique counts into a period total or divide repeat opens by sends.
  const [rows, activity] = await Promise.all([
    prisma.$queryRaw<Bucket[]>`
      WITH events AS (
        SELECT "sentAt" >= ${start} AS present, TO_CHAR("sentAt",${timeFormat}) AS day,
          "campaignId" AS cid,"leadId" AS lid,type
        FROM "EmailLog"
        WHERE "sentAt" >= ${previous} AND "sentAt" < ${end}
          AND type IN ('SENT','REPLIED','OPENED','BOUNCED')
          ${filter ? Prisma.sql`AND "campaignId" = ${filter}` : Prisma.empty}
      ), per_lead AS (
        SELECT present, day, cid, lid, GROUPING(day,cid) AS kind,
          COUNT(*) FILTER (WHERE type='SENT') AS sent,
          COUNT(*) FILTER (WHERE type='OPENED') AS opened,
          COUNT(*) FILTER (WHERE type='REPLIED') AS replied,
          COUNT(*) FILTER (WHERE type='BOUNCED') AS bounced
        FROM events
        GROUP BY GROUPING SETS ((present,lid), (present,lid,day), (present,lid,cid))
      )
      SELECT present AS "current", day AS date,cid AS campaign,kind,
        SUM(sent)::int AS sent, SUM(opened)::int AS opened, SUM(replied)::int AS replied,
        SUM(bounced)::int AS bounced,
        COUNT(lid) FILTER (WHERE sent>0)::int AS reached,
        COUNT(lid) FILTER (WHERE sent>0 AND opened>0)::int AS readers,
        COUNT(lid) FILTER (WHERE sent>0 AND replied>0)::int AS responders
      FROM per_lead WHERE present OR kind=3
      GROUP BY present,kind,day,cid ORDER BY day`,
    analytics ? [] : getActivityLogs(),
  ]);
  const periods = rows.filter((r) => r.kind === 3);
  const points = rows.flatMap((row) => (row.kind === 1 && row.date ? [{ ...row, date: row.date }] : []));
  const first = days ? start : new Date(points[0]?.date || Date.now());
  const byCampaign = new Map(rows.filter((r) => r.kind === 2).map((r) => [r.campaign, r]));
  const campaignRows = campaigns
    .filter((c) => !filter || c.id === filter)
    .map((c) => ({ ...c, ...(byCampaign.get(c.id) || emptyCounts) }))
    .sort((a, b) => b.sent - a.sent);

  return {
    days,
    filter,
    campaigns,
    campaignRows,
    activity,
    points: timeline(points, first, end, !days),
    current: periods.find((p) => p.current) ?? emptyCounts,
    prior: periods.find((p) => !p.current) ?? emptyCounts,
  };
}
export type Report = Awaited<ReturnType<typeof getReport>>;
