"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  LoaderCircle,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { LeadsTable, type Results, statusName } from "@/components/LeadsTable";
import { AddLeadModal } from "@/components/AddLeadModal";
import { pageSize } from "@/app/leads/query";

type Campaign = { id: string; name: string; status: string };

export function LeadsPageClient({ results, campaigns = [] }: { results: Results; campaigns?: Campaign[] }) {
  const [dialog, setDialog] = useState<"single" | "bulk" | null>(null);
  const [notice, setNotice] = useState("");
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState(params.get("q") || "");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const blocklist = "blockedEmails" in results;
  const { page, totalPages, total } = results;
  const campaign = params.get("campaign") || "";
  const status = params.get("status") || "";
  const q = params.get("q") || "";
  const hasFilters = Boolean(query || campaign || status);
  const exportParams = new URLSearchParams({ q: query, campaign, status });

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!timer.current) setQuery(q);
  }, [q]);

  function filter(changes: Record<string, string>) {
    clearTimeout(timer.current);
    timer.current = undefined;
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries({ q: query, ...changes })) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    startTransition(() => router.replace(pathname + (next.size ? "?" + next : ""), { scroll: false }));
    if (changes.page) window.scrollTo({ top: 0 });
  }

  function refresh(message: string) {
    setDialog(null);
    setNotice(message);
    router.refresh();
  }

  return (
    <div className="page space-y-6">
      <header className="page-head">
        <div>
          <h1>{blocklist ? "Blocklist" : "Leads"}</h1>
          <p>
            {blocklist
              ? "Skip these email addresses in campaigns, replies and new Sender batches."
              : "Manage contacts and follow their progress across campaigns."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-[350px]:[&>.btn]:!px-2">
          {!blocklist && total > 0 && (
            <a className="btn" href={"/leads/export?" + exportParams} download title="Export all matching leads">
              <Download size={16} />{" "}
              <span>
                Export<span className="hidden sm:inline"> CSV</span>
              </span>
            </a>
          )}
          <button className="btn" onClick={() => setDialog("bulk")}>
            <Upload size={16} />{" "}
            <span>
              Import<span className="hidden sm:inline"> CSV</span>
            </span>
          </button>
          <button className="btn primary" onClick={() => setDialog("single")}>
            <Plus size={16} />
            {blocklist ? "Block address" : "Add lead"}
          </button>
        </div>
      </header>
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 rounded-xl border border-emerald-400/20 bg-emerald-400/5 px-4 py-3 text-sm text-emerald-200"
        >
          {notice}
          <button aria-label="Dismiss" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
      <section className="panel overflow-hidden" aria-label={blocklist ? "Blocked addresses" : "Campaign leads"}>
        <div className="flex flex-wrap items-center gap-2.5 p-4 sm:p-5">
          <label className="relative min-w-0 flex-1 md:max-w-sm">
            <span className="sr-only">{blocklist ? "Search blocklist" : "Search leads"}</span>
            {pending ? (
              <LoaderCircle size={16} className="muted absolute left-3 top-1/2 -mt-2 animate-spin" />
            ) : (
              <Search size={16} className="muted pointer-events-none absolute left-3 top-1/2 -mt-2" />
            )}
            <input
              className="field w-full !pl-9"
              type="search"
              value={query}
              onChange={(e) => {
                const value = e.currentTarget.value;
                setQuery(value);
                clearTimeout(timer.current);
                timer.current = setTimeout(() => filter({ q: value }), 220);
              }}
              placeholder={blocklist ? "Search blocklist" : "Search leads"}
            />
          </label>
          {!blocklist && (
            <button
              className="btn relative md:hidden"
              aria-label="Filters"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal size={16} />
              {(campaign || status) && (
                <span className="rounded-full bg-violet-400/20 px-1.5 text-xs text-violet-300">
                  {Number(Boolean(campaign)) + Number(Boolean(status))}
                </span>
              )}
            </button>
          )}
          <div
            className={
              blocklist
                ? "contents"
                : (filtersOpen ? "grid" : "hidden") +
                  " w-full min-w-0 gap-2.5 md:ml-auto md:flex md:w-auto md:items-center"
            }
          >
            {!blocklist && (
              <>
                <select
                  aria-label="Filter by campaign"
                  className="field min-w-0 max-w-full md:max-w-[220px]"
                  value={campaign}
                  onChange={(e) => filter({ campaign: e.target.value })}
                >
                  <option value="">All campaigns</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by status"
                  className="field min-w-0"
                  value={status}
                  onChange={(e) => filter({ status: e.target.value })}
                >
                  <option value="">All statuses</option>
                  {["PENDING", "CONTACTED", "REPLIED", "COMPLETED", "BOUNCED", "UNSUBSCRIBED"].map((s) => (
                    <option key={s} value={s}>
                      {statusName(s)}
                    </option>
                  ))}
                </select>
              </>
            )}
            {hasFilters && (
              <button
                className="btn icon max-md:!w-auto max-md:!px-3"
                title="Clear filters"
                aria-label="Clear filters"
                onClick={() => {
                  setQuery("");
                  filter({ q: "", status: "", campaign: "" });
                }}
              >
                <X size={16} />
                {!blocklist && <span className="py-1 md:hidden">Clear filters</span>}
              </button>
            )}
          </div>
        </div>
        <div aria-busy={pending} className={pending ? "opacity-60" : ""}>
          <LeadsTable results={results} filtered={hasFilters} onUpdated={refresh} />
        </div>
        {total > 0 && (
          <footer className="flex items-center justify-between gap-3 border-t border-white/[.07] px-4 py-3 text-xs sm:px-5">
            <p aria-live="polite" className="muted">
              {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total.toLocaleString("en-US")}{" "}
              {blocklist ? "blocked" : total === 1 ? "lead" : "leads"}
            </p>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  className="btn icon"
                  aria-label="Previous page"
                  disabled={pending || page === 1}
                  onClick={() => filter({ page: String(page - 1) })}
                >
                  <ChevronLeft size={16} />
                </button>
                <span>
                  {page} / {totalPages}
                </span>
                <button
                  className="btn icon"
                  aria-label="Next page"
                  disabled={pending || page >= totalPages}
                  onClick={() => filter({ page: String(page + 1) })}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </footer>
        )}
      </section>
      {dialog && (
        <AddLeadModal
          blocklist={blocklist}
          bulk={dialog === "bulk"}
          drafts={campaigns.filter((c) => c.status === "DRAFT")}
          campaignId={campaign}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
