"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Search, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { addLeadsToCampaign, getUnassignedLeads } from "@/actions/leads";
import { Modal } from "@/components/Modal";
import { useWorkspace } from "@/components/LayoutWrapper";

type Results = Awaited<ReturnType<typeof getUnassignedLeads>>;
type Lead = Results["leads"][number];

export function LeadSelectionModal({
  onClose,
  campaignId,
  active,
}: {
  onClose: () => void;
  campaignId: string;
  active: boolean;
}) {
  const { demo } = useWorkspace();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Results>();
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<Map<string, Lead>>(new Map());
  const [review, setReview] = useState(false);
  const [busy, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    setData(undefined);
    setError("");
    const id = setTimeout(
      async () => {
        try {
          const results = await getUnassignedLeads(page, 25, query.trim());
          if (!cancelled) setData(results);
        } catch {
          if (!cancelled) setError("Could not load leads. Change the search or reopen this window.");
        }
      },
      query ? 220 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [page, query]);

  const available = (lead: Lead) =>
    lead.campaignId !== campaignId && !["UNSUBSCRIBED", "BOUNCED"].includes(lead.status);
  const selectable = data?.leads.filter(available) ?? [];
  const all = selectable.length > 0 && selectable.every((l) => selection.has(l.id));

  function select(leads: Lead[], checked: boolean) {
    const updated = new Map(selection);
    for (const lead of leads) {
      if (checked) updated.set(lead.id, lead);
      else updated.delete(lead.id);
    }
    setSelection(updated);
    if (!updated.size) setReview(false);
    setError("");
  }

  function move() {
    setError("");
    start(async () => {
      try {
        const result = await addLeadsToCampaign(campaignId, [...selection.keys()]);
        if (!result.success) return setError(result.error ?? "Check the selection and try again.");
        router.refresh();
        onClose();
      } catch {
        setError("Could not confirm the move. Refresh to check the campaign before retrying.");
      }
    });
  }

  return (
    <Modal
      title={review ? "Review selected leads" : "Add existing leads"}
      onClose={() => {
        if (!busy) onClose();
      }}
      className="max-w-xl"
    >
      <p className="muted text-sm leading-relaxed">
        Moving leads removes them from their current campaign and resets their progress to step one.
      </p>
      {active && !demo && (
        <p className="mt-2 text-sm text-amber-300">This campaign is active. Moving leads will queue emails.</p>
      )}
      {!review && (
        <>
          <div className="relative mt-4">
            <Search size={15} className="muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search leads"
              className="field w-full !pl-9"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Search leads…"
            />
          </div>
          <div className="muted my-3 flex items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={all}
                disabled={!selectable.length}
                onChange={(event) => select(selectable, event.target.checked)}
              />{" "}
              Select page
            </label>
            <div className="flex items-center gap-2">
              <button
                aria-label="Previous page"
                className="btn icon"
                disabled={!data || data.page <= 1}
                onClick={() => setPage(data!.page - 1)}
              >
                <ChevronLeft size={15} />
              </button>
              {data?.page ?? 1} / {data?.totalPages || 1}
              <button
                aria-label="Next page"
                className="btn icon"
                disabled={!data || data.page >= data.totalPages}
                onClick={() => setPage(data!.page + 1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </>
      )}
      <div
        key={review ? "review" : page + query}
        className="mt-3 max-h-[32dvh] divide-y divide-white/[.07] overflow-y-auto rounded-xl border border-white/10"
      >
        {!review && !data?.leads.length && !error && (
          <p role="status" className="muted px-4 py-8 text-center text-sm">
            {data ? "No matching leads." : "Loading leads…"}
          </p>
        )}
        {(review ? [...selection.values()] : (data?.leads ?? [])).map((lead) => (
          <label
            key={lead.id}
            className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-white/[.04] has-[:disabled]:cursor-default has-[:disabled]:opacity-60"
          >
            <input
              type="checkbox"
              checked={selection.has(lead.id)}
              disabled={busy || !available(lead)}
              onChange={(event) => select([lead], event.target.checked)}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {[lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.email}
              </span>
              <span className="muted block truncate text-xs leading-5">
                {(lead.firstName || lead.lastName) && lead.email + " · "}
                {lead.campaign.name}
              </span>
            </span>
            <span className="muted text-xs capitalize">
              {campaignId === lead.campaignId ? "Already added" : lead.status.toLowerCase()}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-300">
          {error}
        </p>
      )}
      <footer className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <button className="btn" disabled={busy} onClick={() => (review ? setReview(false) : onClose())}>
          {review ? "Back" : "Cancel"}
        </button>
        <button
          className="btn primary"
          disabled={busy || !selection.size}
          onClick={review ? move : () => setReview(true)}
        >
          <UserPlus size={15} />{" "}
          {busy
            ? "Moving…"
            : (review ? "Move " : "Review ") + selection.size + (selection.size === 1 ? " lead" : " leads")}
        </button>
      </footer>
    </Modal>
  );
}
