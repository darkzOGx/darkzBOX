"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileUp,
  Mail,
  Save,
  Users,
  X,
} from "lucide-react";
import { createCampaign, updateCampaign } from "@/actions";
import { CampaignSequence, newStep, type EditableStep } from "@/components/CampaignSequence";
import { parseLeadCsv, downloadLeadTemplate, type LeadEntry } from "@/components/lead-csv";
import { cn } from "@/lib/utils";
import {
  defaultSchedule,
  messageText,
  previewText,
  readSchedule,
  scheduleError,
  scheduleLabel,
  sequenceError,
  weekdays,
  type Message,
  type Recipient,
  type Schedule,
  type SequenceStep,
} from "@/app/campaigns/model";

type Campaign = {
  id: string;
  status: string;
  name: string;
  schedule: unknown;
  steps: (SequenceStep & { id: string })[];
  _count: { leads: number };
  leads: Recipient[];
};
const sections = [
  { label: "Basics", heading: "Campaign details", icon: Users },
  { label: "Sequence", heading: "Email sequence", icon: Mail },
  { label: "Schedule", heading: "Sending window", icon: CalendarDays },
  { label: "Review", heading: "Review and preview", icon: Eye },
];
const example = {
  firstName: "Avery",
  lastName: "Miller",
  companyName: "Example",
  email: "avery@example.com",
};

function collectLeads(sources: string[]) {
  const leads = new Map<string, LeadEntry>();
  let skipped = 0;
  try {
    for (const text of sources) {
      if (!text.trim()) continue;
      const result = parseLeadCsv(text);
      skipped += result.duplicates + result.invalid;
      for (const entry of result.entries) {
        if (leads.has(entry.email)) skipped++;
        else leads.set(entry.email, entry);
      }
    }
  } catch (error) {
    return { entries: [], skipped, error: error instanceof Error ? error.message : "Check the CSV format." };
  }
  return {
    entries: [...leads.values()],
    skipped,
    error: skipped && !leads.size ? "Enter a valid email address or remove the import." : "",
  };
}

export function EditCampaignForm({ campaign }: { campaign?: Campaign }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [stage, setStage] = useState(0);
  const [name, setName] = useState(campaign?.name ?? "");
  const [pasted, setPasted] = useState("");
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [loadingFile, setLoadingFile] = useState(false);
  const [schedule, setSchedule] = useState<Schedule>(() => {
    const parsed = readSchedule(campaign?.schedule) ?? defaultSchedule;
    return { ...parsed, timezone: parsed.timezone || defaultSchedule.timezone };
  });
  const [steps, setSteps] = useState<EditableStep[]>(() =>
    campaign?.steps.length ? campaign.steps.map((step) => ({ ...step, key: step.id })) : [newStep("initial")],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imported = useMemo(() => collectLeads([pasted, file?.text ?? ""]), [pasted, file]);
  const amount = campaign?._count.leads ?? imported.entries.length;
  const draft = !campaign || campaign.status === "DRAFT";
  const back = campaign ? "/campaigns/" + campaign.id : "/campaigns";
  const removedVariants = campaign?.steps.some((original) => {
    const current = steps.find((step) => step.id === original.id);
    return original.variants.some((v) => !current?.variants.some((saved) => saved.id === v.id));
  });
  const errors = [
    !name.trim() ? "Enter a campaign name." : imported.error,
    sequenceError(steps, draft),
    scheduleError(schedule),
  ];
  const issue = errors.findIndex(Boolean);
  const saveLabel = campaign ? "Save changes" : "Save draft";
  const preview = stage === 3;

  function go(index: number) {
    setError("");
    setStage(index);
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function upload(input?: File) {
    if (!input) return;
    setError("");
    if (!input.name.toLowerCase().endsWith(".csv")) return setError("Use a CSV file.");
    setLoadingFile(true);
    try {
      const text = await input.text();
      if (!text.trim()) throw new Error("Empty CSV");
      setFile({ name: input.name, text });
    } catch {
      setError("Could not read the CSV. Choose a file with at least one row.");
    } finally {
      setLoadingFile(false);
    }
  }

  async function save() {
    if (busy || loadingFile) return;
    if (issue >= 0) {
      go(issue);
      setError(errors[issue]);
      return;
    }
    const data = {
      name: name.trim(),
      schedule,
      steps: steps.map((step, index) => ({
        id: step.id,
        order: index + 1,
        waitDays: index ? step.waitDays : 0,
        subject: (step.variants[0] ?? step).subject?.trim() || "",
        body: (step.variants[0] ?? step).body,
        enableABTest: !!step.variants.length,
        variants: step.variants.map((v) => ({
          id: v.id,
          name: v.name,
          subject: v.subject?.trim() || "",
          body: v.body,
          weight: v.weight,
        })),
      })),
    };
    // Leave room for the server action envelope inside Next's 1 MB default.
    if (new Blob([JSON.stringify({ ...data, leads: imported.entries })]).size > 900_000) {
      setError(
        "This draft exceeds the request size limit. Shorten the sequence or import leads in smaller batches from Leads.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      let id;
      if (campaign) {
        await updateCampaign(campaign.id, data);
        id = campaign.id;
      } else {
        id = (await createCampaign({ ...data, leads: imported.entries })).id;
      }
      router.push("/campaigns/" + id);
    } catch {
      setError(
        campaign
          ? "Could not save changes. Check the campaign status and try again."
          : "Could not save the draft. Check for blocked, bounced or unsubscribed addresses and try again.",
      );
      setBusy(false);
    }
  }

  return (
    <div className="page space-y-6">
      <header className="page-head">
        <div>
          <h1>{campaign ? "Edit campaign" : "New campaign"}</h1>
          <p>
            {draft
              ? "Save a draft first. Start sending from the campaign page."
              : campaign?.status === "ACTIVE"
                ? "Changes apply to future sends on this active campaign."
                : "Update your messages and sending window."}
          </p>
        </div>
        <Link className="btn" href={back}>
          Cancel
        </Link>
      </header>

      <div className="grid items-start gap-5 text-sm xl:grid-cols-[245px_minmax(0,1fr)] xl:gap-7">
        <nav className="panel grid grid-cols-4 gap-1 p-1.5 xl:grid-cols-1 xl:p-2" aria-label="Campaign setup">
          {sections.map(({ label, icon: Icon }, index) => (
            <button
              key={label}
              disabled={busy || loadingFile}
              aria-current={stage === index ? "step" : undefined}
              onClick={() => go(index)}
              className={cn(
                "flex min-w-0 flex-col items-center gap-2 rounded-lg border border-transparent py-3 text-[11px] font-medium sm:flex-row sm:justify-center sm:text-sm xl:justify-start xl:px-3",
                stage === index
                  ? "border-violet-400/20 bg-violet-400/[.13] text-violet-200"
                  : "muted hover:bg-white/5",
              )}
            >
              <Icon size={16} /> {label}
              {index < stage && !errors[index] && (
                <Check size={14} className="ml-auto hidden text-emerald-300 xl:block" />
              )}
            </button>
          ))}
        </nav>

        <section className="panel min-w-0">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[.07] p-5 sm:px-7">
            <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 text-base font-semibold !outline-none">
              {sections[stage].heading}
            </h2>
            <span className="muted text-xs">
              Step {stage + 1} of {sections.length}
            </span>
          </header>
          <fieldset disabled={busy} className="min-w-0 space-y-5 p-4 sm:p-7" onChange={() => setError("")}>
            {stage === 0 && (
              <>
                <label className="block font-medium">
                  Campaign name
                  <input
                    className="field mt-2 w-full"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Spring partnerships"
                  />
                </label>
                {campaign ? (
                  <p className="muted">
                    <Link href={"/leads?campaign=" + campaign.id} className="text-violet-300 hover:underline">
                      View {amount.toLocaleString("en-US")} {amount === 1 ? "lead" : "leads"}
                    </Link>{" "}
                    assigned to this campaign.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium">
                        Leads <span className="muted font-normal">(optional)</span>
                      </h3>
                      <button
                        className="flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:underline"
                        onClick={() => downloadLeadTemplate()}
                      >
                        <Download size={14} /> CSV template
                      </button>
                    </div>
                    <input
                      hidden
                      ref={fileInput}
                      type="file"
                      accept=".csv"
                      onChange={(e) => {
                        upload(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    {!file ? (
                      <button
                        className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[.015] p-6 transition-colors hover:border-violet-400/60 hover:bg-violet-400/[.04]"
                        disabled={loadingFile}
                        onClick={() => fileInput.current?.click()}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          upload(e.dataTransfer.files[0]);
                        }}
                      >
                        <span className="grid h-10 w-10 place-items-center rounded-xl bg-violet-400/10 text-violet-300">
                          <FileUp size={20} />
                        </span>
                        <span className="font-medium">
                          {loadingFile ? "Reading…" : "Upload a CSV or drop it here"}
                        </span>
                        <span className="muted text-xs">Email, first name, last name, company</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 rounded-lg border border-white/10 p-3">
                        <FileUp size={17} className="shrink-0 text-violet-300" />
                        <span className="truncate">{file.name}</span>
                        <button
                          className="btn icon ml-auto"
                          aria-label="Remove CSV"
                          onClick={() => {
                            setFile(undefined);
                            setError("");
                          }}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    )}
                    <label className="block font-medium">
                      Paste leads <span className="muted font-normal">· one per line</span>
                      <textarea
                        className="field mt-2 min-h-28 w-full resize-y !font-mono !text-[13px] !font-normal"
                        value={pasted}
                        onChange={(e) => setPasted(e.target.value)}
                        placeholder="avery@example.com, Avery, Miller, Example"
                      />
                    </label>
                    <p aria-live="polite" className="muted text-xs leading-5">
                      {imported.error ||
                        amount.toLocaleString("en-US") +
                          (amount === 1 ? " lead detected" : " leads detected")}
                      {!!imported.skipped && " · " + imported.skipped + " invalid or duplicate rows skipped"}
                    </p>
                  </>
                )}
              </>
            )}
            {stage === 1 && (
              <CampaignSequence
                launched={!draft}
                steps={steps}
                onChange={(value) => {
                  setSteps(value);
                  setError("");
                }}
              />
            )}
            {stage === 2 && (
              <ScheduleFields
                schedule={schedule}
                onChange={(value) => {
                  setSchedule(value);
                  setError("");
                }}
              />
            )}
            {preview && (
              <Review
                steps={steps}
                recipients={campaign?.leads ?? imported.entries}
                schedule={schedule}
                amount={amount}
                name={name}
              />
            )}
          </fieldset>
          {removedVariants && (
            <p className="px-5 pb-5 text-sm text-amber-300 sm:px-7">
              Saving will remove the deleted variants from A/B reports. Their emails stay in campaign totals.
            </p>
          )}
          {error && (
            <p role="alert" className="px-5 pb-5 text-sm text-rose-300 sm:px-7">
              {error}
            </p>
          )}
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.07] p-4 sm:px-7 sm:py-5">
            {stage > 0 && (
              <button className="btn" disabled={busy} onClick={() => go(stage - 1)}>
                <ArrowLeft size={15} /> Back
              </button>
            )}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              {(preview || draft) && (
                <button
                  className={cn("btn", preview && "primary")}
                  disabled={busy || loadingFile}
                  onClick={save}
                >
                  <Save size={15} /> {busy ? "Saving…" : saveLabel}
                </button>
              )}
              {!preview && (
                <button
                  className="btn primary"
                  disabled={busy || loadingFile}
                  onClick={() => (errors[stage] ? setError(errors[stage]) : go(stage + 1))}
                >
                  Continue <ArrowRight size={15} />
                </button>
              )}
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}

function ScheduleFields({ schedule, onChange }: { schedule: Schedule; onChange: (value: Schedule) => void }) {
  const zones = useMemo(
    () => [...new Set(["UTC", schedule.timezone, ...Intl.supportedValuesOf("timeZone")])],
    [schedule.timezone],
  );
  return (
    <>
      <div>
        <h3 className="mb-3 font-medium">Sending days</h3>
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2" role="group" aria-label="Sending days">
          {weekdays.map((name, index) => {
            const day = index + 1;
            const selected = schedule.days.includes(day);
            return (
              <button
                key={name}
                aria-pressed={selected}
                onClick={() =>
                  onChange({
                    ...schedule,
                    days: selected ? schedule.days.filter((d) => d !== day) : [...schedule.days, day].sort(),
                  })
                }
                className={cn(
                  "rounded-lg border py-3 text-xs font-medium transition-colors sm:text-sm",
                  selected
                    ? "border-violet-400/40 bg-violet-400/15 text-violet-200"
                    : "muted border-white/10 hover:bg-white/5",
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="min-w-0 font-medium">
          Start time
          <input
            type="time"
            className="field mt-2 w-full"
            value={schedule.start}
            onChange={(e) => onChange({ ...schedule, start: e.target.value })}
          />
        </label>
        <label className="min-w-0 font-medium">
          End time
          <input
            type="time"
            className="field mt-2 w-full"
            value={schedule.end}
            onChange={(e) => onChange({ ...schedule, end: e.target.value })}
          />
        </label>
      </div>
      <label className="block font-medium">
        Time zone
        <select
          className="field mt-2 w-full"
          value={schedule.timezone}
          onChange={(e) => onChange({ ...schedule, timezone: e.target.value })}
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function Review({
  steps,
  recipients,
  schedule,
  amount,
  name,
}: {
  steps: SequenceStep[];
  recipients: Recipient[];
  schedule: Schedule;
  amount: number;
  name: string;
}) {
  const [index, setIndex] = useState(0);
  const [version, setVersion] = useState(0);
  const recipient = recipients[index] ?? example;
  const messages = steps.flatMap<{ message: Message; label: string }>((step, i) =>
    step.variants.length
      ? step.variants.map((v) => ({ message: v, label: "Step " + (i + 1) + " · Variant " + v.name }))
      : [{ message: step, label: "Step " + (i + 1) }],
  );
  const { message } = messages[version];
  const issue = scheduleError(schedule) || sequenceError(steps);
  return (
    <>
      <div>
        <h3 className="break-words font-semibold">{name || "Untitled campaign"}</h3>
        <p className="muted mt-1 text-[13px] leading-6">
          {amount.toLocaleString("en-US")} {amount === 1 ? "lead" : "leads"} · {steps.length}{" "}
          {steps.length === 1 ? "step" : "steps"} · {scheduleLabel(schedule)} · {schedule.start} –{" "}
          {schedule.end} {schedule.timezone}
        </p>
        {issue && <p className="mt-2 text-[13px] text-amber-300">{issue}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex flex-wrap items-center gap-3 font-medium">
          Text preview
          <select
            className="field !w-auto"
            aria-label="Preview message"
            value={version}
            onChange={(e) => setVersion(Number(e.target.value))}
          >
            {messages.map((m, i) => (
              <option key={m.label} value={i}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        {recipients.length > 1 && (
          <div className="muted flex items-center gap-2 text-xs tabular-nums">
            <button
              className="btn icon"
              aria-label="Previous recipient"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            {index + 1} / {recipients.length}
            <button
              className="btn icon"
              aria-label="Next recipient"
              disabled={index + 1 >= recipients.length}
              onClick={() => setIndex(index + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
      <article className="space-y-3 break-words rounded-xl border border-white/10 bg-black/15 p-5">
        <p className="muted text-[13px]">
          {amount ? "To " : "Sample recipient · "}
          {recipient.email}
        </p>
        <h4 className="border-b border-white/10 pb-4 font-medium">
          {previewText(message.subject ?? "", recipient) || "No subject"}
        </h4>
        <p className="whitespace-pre-wrap leading-relaxed text-zinc-300">
          {previewText(messageText(message.body), recipient) || "No message yet."}
        </p>
      </article>
      <p className="muted text-xs leading-5">
        This preview uses standard lead fields and the first option in each spintax group.
        {amount > recipients.length && " Showing the first " + recipients.length + " leads."}
      </p>
    </>
  );
}
