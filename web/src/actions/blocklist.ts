"use server";

import { prisma } from "@/lib/prisma";
import { contactSearch } from "@/app/leads/query";
import { validEmail, type LeadEntry } from "@/components/lead-csv";

export async function getBlockedEmails(page = 1, limit = 50, search = "") {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) return { blockedEmails: [], total: 0, totalPages: 0, page: 1 };
  const { term, fields } = contactSearch(search);
  const where = {
    workspaceId: workspace.id,
    OR: search.trim() ? [...fields, { reason: term }] : undefined,
  };
  const total = await prisma.blockedEmail.count({ where });
  const totalPages = Math.ceil(total / limit);
  const current = Math.min(Math.max(1, page), totalPages || 1);
  const blockedEmails = await prisma.blockedEmail.findMany({
    where,
    take: limit,
    skip: (current - 1) * limit,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return { blockedEmails, total, totalPages, page: current };
}

export async function addBulkToBlocklist(entries: LeadEntry[], reason?: string) {
  const workspace = await prisma.workspace.findFirst({ select: { id: true } });
  if (!workspace) return { error: "Set up a workspace before blocking addresses." };
  const data = entries
    .map((entry) => ({
      workspaceId: workspace.id,
      email: entry.email.trim().toLowerCase(),
      firstName: entry.firstName?.trim() || null,
      lastName: entry.lastName?.trim() || null,
      reason: reason?.trim() || null,
    }))
    .filter((entry) => validEmail(entry.email));
  const { count } = await prisma.blockedEmail.createMany({ data, skipDuplicates: true });
  if (!count) return { error: "All addresses are already blocked or invalid." };
  return { added: count, skipped: entries.length - count };
}

export async function removeFromBlocklist(id: string) {
  const workspace = await prisma.workspace.findFirstOrThrow({ select: { id: true } });
  await prisma.blockedEmail.delete({ where: { id, workspaceId: workspace.id } });
}
