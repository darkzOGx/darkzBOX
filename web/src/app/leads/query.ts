import type { Prisma } from "@prisma/client";

export const pageSize = 20;

export function contactSearch(q: string) {
  const contains = (value: string) =>
    ({ contains: value.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" }) as const;
  const term = contains(q.trim());
  const [first, ...last] = q.trim().split(/\s+/);
  const fields = [
    { email: term },
    { firstName: term },
    { lastName: term },
    ...(last.length ? [{ firstName: contains(first), lastName: contains(last.join(" ")) }] : []),
  ];
  return { term, fields };
}

export function leadWhere(workspaceId: string, q = "", campaign = "", status = ""): Prisma.LeadWhereInput {
  const { term, fields } = contactSearch(q);
  return {
    campaign: { workspaceId },
    campaignId: campaign || undefined,
    status: status || undefined,
    OR: q.trim() ? [...fields, { companyName: term }, { campaign: { name: term } }] : undefined,
  };
}
