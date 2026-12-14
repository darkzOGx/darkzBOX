"use client";

import { useRef, useState } from "react";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { importLeads } from "@/actions/leads";
import { addBulkToBlocklist } from "@/actions/blocklist";
import { Modal } from "@/components/Modal";
import { downloadLeadTemplate, parseLeadCsv, validEmail } from "@/components/lead-csv";

interface Props {
  blocklist: boolean;
  bulk: boolean;
  drafts: { id: string; name: string }[];
  campaignId?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function AddLeadModal({ blocklist, bulk, drafts, campaignId, onClose, onSaved }: Props) {
  const [preview, setPreview] = useState<ReturnType<typeof parseLeadCsv>>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const title = bulk
    ? blocklist
      ? "Import blocked addresses"
      : "Import leads"
    : blocklist
      ? "Block an address"
      : "Add lead";
  const verb = blocklist ? "Block" : bulk ? "Import" : "Add lead";

  async function readFile(input?: File) {
    setPreview(undefined);
    setError("");
    if (!input) return;
    try {
      const result = parseLeadCsv(await input.text());
      if (input !== file.current?.files?.[0]) return;
      if (!result.entries.length) {
        setError("No valid addresses found. Include an email column or put the address first.");
        return;
      }
      if (new Blob([JSON.stringify(result.entries)]).size > 900_000) {
        setError("The rows exceed the request size limit. Split the file into smaller batches.");
        return;
      }
      setPreview(result);
    } catch (err) {
      if (input === file.current?.files?.[0])
        setError(err instanceof Error ? err.message : "Unable to read this CSV.");
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const entries = bulk
      ? preview?.entries
      : [
          {
            email: field("email"),
            firstName: field("firstName"),
            lastName: field("lastName"),
            companyName: field("companyName"),
          },
        ];
    if (!entries?.length || !entries.every((entry) => validEmail(entry.email))) {
      setError("Enter a valid email address.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = blocklist
        ? await addBulkToBlocklist(entries, field("reason"))
        : await importLeads(entries, field("campaignId"));
      if (!("added" in result) || result.added === undefined) {
        setError(result.error || "No entries added.");
        return;
      }
      const skipped = result.skipped + (preview ? preview.invalid + preview.duplicates : 0);
      const destination = "campaign" in result ? result.campaign : "the blocklist";
      onSaved(
        `Added ${result.added} ${result.added === 1 ? "address" : "addresses"} to ${destination}.${skipped ? " Skipped " + skipped + " invalid, duplicate or excluded rows." : ""}`,
      );
    } catch {
      setError("Could not save the addresses. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={title}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form onSubmit={submit} className="text-sm">
        <fieldset className="min-w-0 space-y-4" disabled={saving}>
          {bulk ? (
            <>
              <p className="muted leading-relaxed">
                Include an email column. Names{!blocklist && " and company"} are optional.
              </p>
              <input
                ref={file}
                className="field block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-sm file:text-white"
                type="file"
                accept=".csv,.txt"
                aria-label="CSV file"
                required
                onChange={(e) => readFile(e.currentTarget.files?.[0])}
              />
              <button
                type="button"
                className="inline-flex items-center gap-2 text-xs font-medium text-violet-300 hover:underline"
                onClick={() => downloadLeadTemplate(blocklist)}
              >
                <Download size={14} /> Download CSV template
              </button>
              {preview && (
                <div className="overflow-hidden rounded-lg border border-white/10 text-xs">
                  <p className="flex flex-wrap gap-3 bg-white/5 px-3 py-2.5">
                    <strong className="text-emerald-300">{preview.entries.length} valid</strong>
                    <span className="muted">
                      {preview.duplicates} {preview.duplicates === 1 ? "duplicate" : "duplicates"}
                    </span>
                    <span className="muted">{preview.invalid} invalid</span>
                  </p>
                  <ul className="divide-y divide-white/5">
                    {preview.entries.slice(0, 4).map((entry) => (
                      <li key={entry.email} className="flex justify-between gap-2 px-3 py-2">
                        <span className="truncate">{entry.email}</span>
                        <span className="muted truncate">
                          {entry.firstName} {entry.lastName}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {preview.entries.length > 4 && (
                    <p className="muted px-3 pb-2">+ {preview.entries.length - 4} more</p>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <label className="block">
                Email address
                <input
                  name="email"
                  type="email"
                  required
                  autoFocus
                  maxLength={254}
                  placeholder="name@example.com"
                  className="field mt-1.5 w-full"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  First name
                  <input name="firstName" className="field mt-1.5 w-full" />
                </label>
                <label>
                  Last name
                  <input name="lastName" className="field mt-1.5 w-full" />
                </label>
              </div>
              {!blocklist && (
                <label className="block">
                  Company
                  <input name="companyName" className="field mt-1.5 w-full" />
                </label>
              )}
            </>
          )}
          {blocklist ? (
            <label className="block">
              Reason <span className="muted">(optional)</span>
              <input name="reason" placeholder="e.g. Requested removal" className="field mt-1.5 w-full" />
            </label>
          ) : (
            <div>
              <label className="block">
                Draft campaign
                <select
                  name="campaignId"
                  className="field mt-1.5 w-full"
                  defaultValue={
                    drafts.find((d) => d.id === campaignId)?.id ||
                    drafts.find((d) => d.name === "General Leads")?.id ||
                    ""
                  }
                >
                  {!drafts.some((d) => d.name === "General Leads") && (
                    <option value="">Create General Leads</option>
                  )}
                  {drafts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted mt-2 text-xs leading-5">
                No email will be sent. Duplicate, blocked, bounced and unsubscribed addresses are skipped.
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-rose-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" type="submit" disabled={bulk && !preview}>
              {saving ? <LoaderCircle className="animate-spin" size={16} /> : bulk && <FileUp size={16} />}
              {verb}
              {bulk && preview ? " " + preview.entries.length : ""}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
