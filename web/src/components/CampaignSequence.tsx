"use client";

import { useState } from "react";
import { Clock3, FlaskConical, Plus, Trash2 } from "lucide-react";
import { RichTextEditor } from "@/components/RichTextEditor";
import { balanceVariants, type SequenceStep, type Variant } from "@/app/campaigns/model";
import { cn } from "@/lib/utils";

export type EditableStep = SequenceStep & { id?: string; key: string; saved?: Variant[] };
export function newStep(key: string, waitDays = 0): EditableStep {
  return { key, subject: "", body: "", waitDays, variants: [] };
}

export function CampaignSequence({
  steps,
  launched,
  onChange,
}: {
  steps: EditableStep[];
  launched: boolean;
  onChange: (steps: EditableStep[]) => void;
}) {
  return (
    <div className="space-y-5">
      {launched && (
        <p className="muted text-sm">
          You can edit messages and the sending window. Step order and delays stay fixed after launch.
        </p>
      )}
      {steps.map((step, i) => (
        <StepEditor
          key={step.key}
          step={step}
          launched={launched}
          index={i}
          onChange={(updated) => onChange(steps.map((item) => (step === item ? updated : item)))}
          remove={
            !launched && steps.length > 1 ? () => onChange(steps.filter((item) => item !== step)) : undefined
          }
        />
      ))}
      {!launched && (
        <button
          className="btn w-full !border-dashed"
          onClick={() => onChange([...steps, newStep(crypto.randomUUID(), 2)])}
        >
          <Plus size={16} /> Add follow-up
        </button>
      )}
    </div>
  );
}

function StepEditor({
  step,
  launched,
  index,
  onChange,
  remove,
}: {
  step: EditableStep;
  launched: boolean;
  index: number;
  onChange: (step: EditableStep) => void;
  remove?: () => void;
}) {
  const [selected, setSelected] = useState(0);
  const { variants } = step;
  const active = variants[selected];
  const total = variants.reduce((sum, v) => sum + v.weight, 0);
  const label = index ? "Follow-up " + index : "Initial email";

  function toggleTest() {
    const first = variants[0] ?? step;
    const message = { subject: first.subject, body: first.body };
    if (variants.length) {
      onChange({ ...step, ...message, saved: variants, variants: [] });
    } else {
      const test = step.saved
        ? [{ ...step.saved[0], ...message }, ...step.saved.slice(1)]
        : ["A", "B"].map((name) => ({ name, ...message, weight: 50 }));
      onChange({ ...step, variants: test });
    }
    setSelected(0);
  }

  function edit(change: Partial<Variant>) {
    if (active) {
      onChange({ ...step, variants: variants.map((v) => (v === active ? { ...v, ...change } : v)) });
    } else {
      onChange({ ...step, ...change });
    }
  }

  function addVariant() {
    const copy = { name: "", subject: active.subject, body: active.body, weight: 0 };
    onChange({ ...step, variants: balanceVariants([...variants, copy]) });
    setSelected(variants.length);
  }

  function removeVariant() {
    onChange({ ...step, variants: balanceVariants(variants.filter((v) => v !== active)) });
    setSelected(Math.max(0, selected - 1));
  }

  return (
    <section className="space-y-4 rounded-xl border border-white/10 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-medium">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-violet-400/15 text-xs text-violet-200">
            {index + 1}
          </span>
          {label}
        </h3>
        <div className="flex items-center gap-2">
          <button
            aria-pressed={!!active}
            onClick={toggleTest}
            className={cn("btn", active && "!border-violet-400/40 !bg-violet-400/10 !text-violet-200")}
          >
            <FlaskConical size={15} /> A/B test
          </button>
          {remove && (
            <button className="btn icon" aria-label={"Remove " + label} title="Remove step" onClick={remove}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
      {index > 0 && (
        <label className="muted flex flex-wrap items-center gap-2 text-[13px]">
          <Clock3 size={15} /> Wait
          <input
            type="number"
            disabled={launched}
            aria-label={"Wait days for " + label}
            min={0}
            step={1}
            className="field !w-20"
            value={Number.isNaN(step.waitDays) ? "" : step.waitDays}
            onChange={(e) => onChange({ ...step, waitDays: e.target.valueAsNumber })}
          />
          days after the previous email
        </label>
      )}
      {active && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Edit a variant">
            {variants.map((v, i) => (
              <button
                key={v.name}
                aria-pressed={i === selected}
                onClick={() => setSelected(i)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-[13px] font-medium",
                  selected === i
                    ? "border-violet-400/40 bg-violet-400/10 text-violet-200"
                    : "muted border-white/10 hover:bg-white/5",
                )}
              >
                {v.name} · {v.weight || 0}%
              </button>
            ))}
            {variants.length < 4 && (
              <button className="btn icon" aria-label="Add variant" title="Add variant" onClick={addVariant}>
                <Plus size={15} />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <label className="flex items-center gap-2">
              Variant {active.name} share
              <input
                className="field !w-20"
                type="number"
                min={1}
                max={100}
                step={1}
                value={active.weight || ""}
                onChange={(e) => edit({ weight: e.target.valueAsNumber || 0 })}
              />{" "}
              %
            </label>
            <span className={total === 100 ? "muted" : "text-amber-300"}>{total}% total</span>
            {variants.length > 2 && (
              <button onClick={removeVariant} className="ml-auto text-rose-300 hover:underline">
                Remove {active.name}
              </button>
            )}
          </div>
        </div>
      )}
      <label className="block font-medium">
        Subject
        <input
          className="field mt-2 w-full"
          value={(active ?? step).subject ?? ""}
          placeholder="Write a subject line"
          onChange={(e) => edit({ subject: e.target.value })}
        />
      </label>
      <RichTextEditor
        key={active?.name ?? "single"}
        content={(active ?? step).body}
        onChange={(body) => edit({ body })}
        label={label + (active ? " variant " + active.name : "") + " body"}
        minHeight="140px"
        placeholder="Write your email…"
      />
    </section>
  );
}
