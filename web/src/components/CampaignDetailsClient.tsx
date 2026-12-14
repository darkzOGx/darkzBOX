"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock3,
  FlaskConical,
  MailOpen,
  Pencil,
  Reply,
  Send,
  UserPlus,
  Users,
} from "lucide-react";
import { CampaignAction, CampaignStatus } from "@/components/CampaignControls";
import { LeadSelectionModal } from "@/components/LeadSelectionModal";
import {
  messageText,
  scheduleError,
  scheduleLabel,
  sequenceError,
  type Schedule,
  type SequenceStep,
  type Variant,
  type summarizeCampaign,
} from "@/app/campaigns/model";

type Stats = ReturnType<typeof summarizeCampaign>;
type Campaign = {
  id: string;
  name: string;
  status: string;
  created: string;
  schedule: Schedule | null;
  accounts: number;
  leads: number;
  remaining: number;
  held: string[];
  pauseReason: string | null;
  stats: Stats;
  steps: (Omit<SequenceStep, "variants"> & {
    id: string;
    variants: (Variant & { id: string; stats: Stats })[];
  })[];
};
const format = (n: number) => n.toLocaleString("en-US");

export function CampaignDetailsClient({ campaign: c }: { campaign: Campaign }) {
  const [moving, setMoving] = useState(false);
  const editUrl = "/campaigns/" + c.id + "/edit";
  const leadsUrl = "/leads?campaign=" + c.id;
  const active = c.status === "ACTIVE";
  const validTime = c.schedule && !scheduleError(c.schedule);
  const issue = sequenceError(c.steps);
  const review = [
    { done: !issue, label: issue || "All messages complete", href: editUrl },
    {
      done: !!validTime,
      label: validTime ? "Sending window set" : "Set a window and time zone",
      href: editUrl,
    },
    {
      done: c.accounts > 0,
      label: c.accounts ? "Sending account connected" : "Connect a sending account",
      href: "/settings",
    },
    {
      done: c.remaining > 0,
      label: c.remaining ? format(c.remaining) + " with steps remaining" : "Add leads to continue",
      href: leadsUrl,
    },
  ];
  const metrics = [
    {
      title: "Leads",
      value: format(c.leads),
      info: format(c.stats.reached) + " reached",
      icon: Users,
      color: "text-violet-300",
    },
    {
      title: "Emails sent",
      value: format(c.stats.sent),
      info: "Across all steps",
      icon: Send,
      color: "text-sky-300",
    },
    {
      title: "Open rate",
      value: c.stats.openRate,
      info: format(c.stats.opened) + " opened",
      icon: MailOpen,
      color: "text-amber-300",
    },
    {
      title: "Reply rate",
      value: c.stats.replyRate,
      info: format(c.stats.replied) + " replied",
      icon: Reply,
      color: "text-emerald-300",
    },
  ];

  return (
    <div className="page space-y-6">
      <Link href="/campaigns" className="muted inline-flex items-center gap-2 text-sm hover:text-white">
        <ArrowLeft size={15} /> Campaigns
      </Link>
      <header className="page-head">
        <div className="min-w-0">
          <h1 className="break-words">{c.name}</h1>
          <div className="muted mt-2 flex flex-wrap items-center gap-3 text-xs">
            <CampaignStatus status={c.status} /> Created {c.created}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={editUrl} className="btn">
            <Pencil size={15} /> Edit sequence
          </Link>
          {c.status !== "COMPLETED" && (
            <>
              <button className="btn" onClick={() => setMoving(true)}>
                <UserPlus size={16} /> Add leads
              </button>
              <CampaignAction campaign={c} disabled={!active && review.some((item) => !item.done)} />
            </>
          )}
        </div>
      </header>

      {c.pauseReason && (
        <p className="panel p-4 text-sm text-amber-200" role="status">
          {c.pauseReason}
        </p>
      )}
      {c.held.length > 0 && (
        <details className="panel p-4 text-sm text-amber-200">
          <summary className="cursor-pointer">
            {format(c.held.length)} unconfirmed {c.held.length === 1 ? "send" : "sends"}
          </summary>
          <p className="my-2">
            Automatic retries are on hold. Check your mail provider’s sent folder before contacting these
            leads again.
          </p>
          <ul className="max-h-36 overflow-auto">
            {c.held.map((email, index) => (
              <li key={index}>{email}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ title, value, icon: Icon, info, color }) => (
          <div className="panel min-w-0 p-4 sm:p-5" key={title}>
            <h2 className="muted flex items-center gap-2 text-[13px] font-medium">
              <Icon size={16} className={color} /> {title}
            </h2>
            <p className="my-2 break-words text-2xl font-semibold tracking-tight tabular-nums sm:text-[27px]">
              {value}
            </p>
            <p className="muted text-xs">{info}</p>
          </div>
        ))}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_310px]">
        <section className="panel min-w-0">
          <div className="flex items-center justify-between border-b border-white/[.08] p-5">
            <h2 className="font-semibold">Email sequence</h2>
            <span className="muted text-xs">
              {c.steps.length} {c.steps.length === 1 ? "step" : "steps"}
            </span>
          </div>
          <ol className="divide-y divide-white/[.07]">
            {c.steps.map((step, index) => (
              <li key={step.id} className="flex gap-3 px-4 py-5 sm:gap-4 sm:p-6">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-400/[.13] text-sm font-semibold text-violet-200">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-3">
                  <header className="flex min-h-8 flex-wrap items-center justify-between gap-2 text-sm">
                    <h3 className="font-medium">{index ? "Follow-up " + index : "Initial email"}</h3>
                    {index > 0 && (
                      <span className="muted flex items-center gap-1.5 text-xs">
                        <Clock3 size={13} /> After {step.waitDays} {step.waitDays === 1 ? "day" : "days"}
                      </span>
                    )}
                  </header>
                  {step.variants.length ? (
                    step.variants.map((v) => (
                      <div key={v.id} className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 text-violet-300">
                            <FlaskConical size={14} /> Variant {v.name} · {v.weight}%
                          </span>
                          <span className="muted">{format(v.stats.sent)} sent</span>
                          {v.stats.opened + v.stats.replied > 0 && (
                            <span className="muted">
                              {v.stats.openRate} opened · {v.stats.replyRate} replied
                            </span>
                          )}
                        </div>
                        <Email subject={v.subject} body={v.body} />
                      </div>
                    ))
                  ) : (
                    <Email subject={step.subject} body={step.body} />
                  )}
                </div>
              </li>
            ))}
          </ol>
          {!c.steps.length && <p className="muted p-6 text-sm">Edit the sequence to add the first email.</p>}
        </section>

        <aside className="grid min-w-0 gap-5 md:grid-cols-2 xl:grid-cols-1">
          <section className="panel p-5">
            <h2 className="font-semibold">
              {active || c.status === "COMPLETED" ? "Campaign setup" : "Launch checklist"}
            </h2>
            <ul className="mt-4 space-y-3">
              {review.slice(0, c.status === "COMPLETED" ? 3 : 4).map(({ done, label, href }) => (
                <li key={label}>
                  <Link
                    href={href}
                    className="group flex items-start gap-2 text-[13px] leading-5 text-zinc-300 hover:text-white"
                  >
                    {done ? (
                      <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-300" />
                    ) : (
                      <CircleAlert size={16} className="mt-0.5 shrink-0 text-amber-300" />
                    )}
                    {label}
                    <ArrowUpRight size={14} className="muted ml-auto mt-0.5 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={leadsUrl} className="btn mt-5 w-full">
              <Users size={15} /> View leads
            </Link>
          </section>
          <section className="panel p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <CalendarDays size={17} className="text-violet-300" /> Sending window
            </h2>
            {validTime && c.schedule ? (
              <div className="mt-4 space-y-1 text-sm">
                <p>{scheduleLabel(c.schedule)}</p>
                <p className="muted">
                  {c.schedule.start} – {c.schedule.end}
                </p>
                <p className="muted break-words">{c.schedule.timezone}</p>
              </div>
            ) : (
              <p className="muted mt-4 text-sm">Edit the sequence to confirm a valid schedule.</p>
            )}
          </section>
        </aside>
      </div>
      {moving && <LeadSelectionModal campaignId={c.id} active={active} onClose={() => setMoving(false)} />}
    </div>
  );
}

function Email({ subject, body }: { subject: string | null; body: string }) {
  return (
    <details
      open
      className="group overflow-hidden rounded-xl border border-white/[.08] bg-black/[.13] text-sm"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 break-words p-4 font-medium">
        <span className="min-w-0">{subject || "No subject"}</span>
        <ChevronDown size={15} className="muted shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <p className="whitespace-pre-wrap break-words px-4 pb-4 leading-relaxed text-zinc-300">
        {messageText(body) || "No message yet."}
      </p>
    </details>
  );
}
