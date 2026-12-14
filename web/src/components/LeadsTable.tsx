"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Inbox, ShieldBan, ShieldCheck, Trash2, Users } from "lucide-react";
import { deleteLead } from "@/actions";
import { getBlockedEmails, removeFromBlocklist } from "@/actions/blocklist";
import type { getUnassignedLeads } from "@/actions/leads";
import { LeadAvatar } from "@/components/LeadAvatar";
import { Modal } from "@/components/Modal";

export type Results =
  | Awaited<ReturnType<typeof getUnassignedLeads>>
  | Awaited<ReturnType<typeof getBlockedEmails>>;
const colors: Record<string, string> = {
  REPLIED: "text-emerald-300 bg-emerald-400/10",
  CONTACTED: "text-violet-300 bg-violet-400/10",
  BOUNCED: "text-rose-300 bg-rose-400/10",
  UNSUBSCRIBED: "text-orange-300 bg-orange-400/10",
  COMPLETED: "text-sky-300 bg-sky-400/10",
};

export function statusName(value: string) {
  return value.slice(0, 1).toUpperCase() + value.slice(1).toLowerCase();
}

function address(email: string) {
  const split = email.indexOf("@") + 1;
  return (
    <>
      {email.slice(0, split)}
      <wbr />
      {email.slice(split)}
    </>
  );
}

export function LeadsTable({
  results,
  filtered,
  onUpdated,
}: {
  results: Results;
  filtered: boolean;
  onUpdated: (message: string) => void;
}) {
  const [target, setTarget] = useState<{ id: string; email: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [timeZone, setTimeZone] = useState("UTC");
  useEffect(() => setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const blocked = "blockedEmails" in results;
  const rows = blocked ? results.blockedEmails : results.leads;
  const EmptyIcon = blocked ? ShieldBan : Users;

  async function remove() {
    if (!target) return;
    setSaving(true);
    setError(false);
    try {
      if (blocked) await removeFromBlocklist(target.id);
      else await deleteLead(target.id);
      if (!blocked) window.dispatchEvent(new Event("darkzbox:inbox"));
      setTarget(null);
      onUpdated((blocked ? "Unblocked " : "Deleted lead ") + target.email + ".");
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!rows.length)
    return (
      <div className="flex flex-col items-center gap-2 border-t border-white/[.07] px-6 py-16 text-center text-sm">
        <EmptyIcon size={27} className="muted mb-2" />
        <h2 className="font-semibold">
          {filtered ? "No matches" : blocked ? "No addresses blocked" : "No leads yet"}
        </h2>
        <p className="muted">
          {filtered
            ? "Try a different search or clear the filters."
            : blocked
              ? "Block a single address or import a CSV."
              : "Import a CSV or add your first contact to a draft."}
        </p>
      </div>
    );

  return (
    <>
      <table className="w-full table-fixed text-left text-[13px]">
        <thead className="border-y border-white/[.07] bg-white/[.025] text-xs text-[#a7a7b4] [&_th]:py-3 [&_th]:font-medium">
          <tr>
            <th className="pl-4 sm:pl-5 md:w-[33%]">{blocked ? "Blocked address" : "Contact"}</th>
            <th className="hidden sm:table-cell">{blocked ? "Reason" : "Company"}</th>
            <th className="hidden md:table-cell">{blocked ? "Added" : "Campaign"}</th>
            {!blocked && <th className="hidden w-[135px] lg:table-cell">Status</th>}
            <th className="w-[4.6rem] pr-3 text-right sm:w-24 sm:pr-5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[.055]">
          {rows.map((row) => {
            const name = [row.firstName, row.lastName].filter(Boolean).join(" ");
            const badge = "status" in row && (
              <span
                className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium leading-none ${colors[row.status] || "bg-white/[.065] text-zinc-300"}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {statusName(row.status)}
              </span>
            );
            const campaignOrDate =
              "campaign" in row ? (
                <Link
                  href={"/campaigns/" + row.campaign.id}
                  className="block truncate text-violet-300 hover:underline"
                  title={row.campaign.name}
                >
                  {row.campaign.name}
                </Link>
              ) : (
                new Date(row.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  timeZone,
                })
              );
            const detail = "reason" in row ? row.reason : row.companyName;
            const contact = (
              <span className="block min-w-0" title={row.email}>
                <span className="block truncate font-medium text-zinc-100 max-sm:whitespace-normal max-sm:break-words">
                  {name || address(row.email)}
                </span>
                {name && (
                  <span className="muted mt-0.5 block truncate text-xs max-sm:whitespace-normal max-sm:break-words">
                    {address(row.email)}
                  </span>
                )}
              </span>
            );
            const reply =
              "_count" in row && row._count.logs > 0 ? "/unibox?lead=" + encodeURIComponent(row.id) : "";
            return (
              <tr key={row.id} className="transition-colors hover:bg-white/[.025]">
                <td className="py-3.5 pl-4 pr-1 sm:pl-5 sm:pr-5">
                  <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <LeadAvatar name={name} email={row.email} />
                    {reply ? (
                      <Link href={reply} className="min-w-0 hover:underline">
                        {contact}
                      </Link>
                    ) : (
                      contact
                    )}
                  </div>
                  <div className="ml-11 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:ml-12 lg:hidden">
                    {detail && <span className="muted truncate sm:hidden">{detail}</span>}
                    <span className="muted max-w-full truncate md:hidden">{campaignOrDate}</span>
                    {badge}
                  </div>
                </td>
                <td className="hidden pr-5 text-zinc-300 sm:table-cell">
                  <div className="truncate" title={detail || undefined}>
                    {detail || "—"}
                  </div>
                </td>
                <td className="muted hidden pr-5 md:table-cell">{campaignOrDate}</td>
                {"status" in row && <td className="hidden lg:table-cell">{badge}</td>}
                <td className="pr-2 sm:pr-4">
                  <div className="flex items-center justify-end">
                    {reply && (
                      <Link
                        href={reply}
                        aria-label={"Open thread with " + row.email}
                        title="Open thread"
                        className="muted rounded-lg p-2 hover:bg-violet-400/10 hover:!text-violet-300"
                      >
                        <Inbox size={16} />
                      </Link>
                    )}
                    <button
                      title={blocked ? "Unblock address" : "Delete lead"}
                      aria-label={(blocked ? "Unblock " : "Delete ") + row.email}
                      className="muted rounded-lg p-2 hover:bg-white/5 hover:!text-white"
                      onClick={() => {
                        setError(false);
                        setTarget(row);
                      }}
                    >
                      {blocked ? <ShieldCheck size={16} /> : <Trash2 size={16} />}
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {target && (
        <Modal
          title={blocked ? "Unblock address?" : "Delete lead?"}
          onClose={() => {
            if (!saving) setTarget(null);
          }}
        >
          <p className="muted break-words text-sm leading-6">
            {blocked ? (
              <>
                Campaigns can contact <strong className="text-white">{target.email}</strong> again if eligible.
              </>
            ) : (
              <>
                Remove <strong className="text-white">{target.email}</strong> and its inbox conversation from this
                workspace? Email logs are retained.
              </>
            )}
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-300">
              Could not update this address. Please try again.
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn" disabled={saving} onClick={() => setTarget(null)}>
              Cancel
            </button>
            <button className={blocked ? "btn primary" : "btn danger"} disabled={saving} onClick={remove}>
              {blocked ? "Unblock" : "Delete lead"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
