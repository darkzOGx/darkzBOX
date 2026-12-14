"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Pencil, Search, Send } from "lucide-react";
import type { getCampaigns } from "@/actions";
import { CampaignAction, CampaignStatus } from "@/components/CampaignControls";
import { CampaignIcon } from "@/components/CampaignIcon";
import { cn } from "@/lib/utils";
import styles from "@/app/campaigns/campaigns.module.css";

const filters = ["All", "Active", "Paused", "Draft", "Completed"];

export function CampaignsTable({ campaigns }: { campaigns: Awaited<ReturnType<typeof getCampaigns>> }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const search = query.trim().toLowerCase();
  const matches = campaigns.filter((c) => c.name.toLowerCase().includes(search));
  const visible = matches.filter((c) => filter === "All" || c.status === filter.toUpperCase());
  const reset = () => {
    setQuery("");
    setFilter("All");
  };

  return (
    <section className={cn("panel", styles.list)} aria-label="Campaign list">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[.07] p-4 sm:px-5">
        <div className="hidden flex-wrap gap-1 sm:flex" role="group" aria-label="Filter by status">
          {filters.map((label) => {
            const count =
              label === "All" ? matches.length : matches.filter((c) => c.status === label.toUpperCase()).length;
            return (
              <button
                key={label}
                aria-pressed={filter === label}
                onClick={() => setFilter(label)}
                className={cn(
                  "rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  filter === label
                    ? "bg-violet-400/[.14] text-violet-200"
                    : "muted hover:bg-white/5 hover:text-white",
                )}
              >
                {label} <span className="ml-1 text-xs tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
        <select
          className="field w-[40%] sm:hidden"
          aria-label="Filter by status"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          {filters.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
        <div className="relative min-w-0 flex-1 sm:max-w-60 sm:min-w-44">
          <Search size={15} className="muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            className="field w-full !pl-9"
            placeholder="Search…"
            aria-label="Search campaigns"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      {!visible.length ? (
        <div className="px-6 py-16 text-center">
          <Send size={24} className="mx-auto mb-4 text-violet-300" />
          <p role="status" className="font-semibold">
            {campaigns.length ? "No matching campaigns" : "No campaigns yet"}
          </p>
          {campaigns.length ? (
            <button className="btn mt-4" onClick={reset}>
              Clear filters
            </button>
          ) : (
            <p className="muted mt-2 text-sm">Create your first campaign to start planning a sequence.</p>
          )}
        </div>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Campaign</th>
              <th scope="col">Status</th>
              <th scope="col">Leads reached</th>
              <th scope="col">Sent</th>
              <th scope="col">Open rate</th>
              <th scope="col">Reply rate</th>
              <th scope="col" className="text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => (
              <tr key={c.id}>
                <th scope="row">
                  <Link
                    className="flex items-center gap-3 font-medium hover:text-violet-300"
                    href={"/campaigns/" + c.id}
                  >
                    <CampaignIcon name={c.name} />
                    <span className="min-w-0">
                      <span className="block break-words">{c.name}</span>
                      <span className="muted mt-1 block text-xs font-normal">Created {c.created}</span>
                    </span>
                  </Link>
                </th>
                <td>
                  <CampaignStatus status={c.status} />
                </td>
                <td data-label="Reached">
                  <span>
                    {c.reached.toLocaleString("en-US")}{" "}
                    <span className="muted">/ {c.leads.toLocaleString("en-US")}</span>
                  </span>
                  <span className="mt-2 block h-1 w-full max-w-28 overflow-hidden rounded-full bg-white/10">
                    <span
                      className="block h-full rounded-full bg-violet-400"
                      style={{ width: (c.leads ? Math.min(100, (c.reached / c.leads) * 100) : 0) + "%" }}
                    />
                  </span>
                </td>
                <td data-label="Sent">{c.sent.toLocaleString("en-US")}</td>
                <td data-label="Open rate">{c.openRate}</td>
                <td data-label="Reply rate">{c.replyRate}</td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    {c.status === "ACTIVE" ? (
                      <CampaignAction campaign={c} compact />
                    ) : (
                      <Link
                        className="btn icon"
                        title="Review campaign"
                        aria-label={"Review " + c.name}
                        href={"/campaigns/" + c.id}
                      >
                        <ArrowUpRight size={16} />
                      </Link>
                    )}
                    <Link
                      className="btn icon"
                      title="Edit campaign"
                      aria-label={"Edit " + c.name}
                      href={"/campaigns/" + c.id + "/edit"}
                    >
                      <Pencil size={15} />
                    </Link>
                    <CampaignAction campaign={c} compact remove />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
