"use client";

import { useState, type FormEvent } from "react";
import { Bot, Check, Clock3, KeyRound, Save, Send, SlidersHorizontal } from "lucide-react";
import { RichTextEditor } from "@/components/RichTextEditor";
import { useWorkspace } from "@/components/LayoutWrapper";

interface ReplyGuyProps {
  enabled: boolean;
  workersEnabled: boolean;
  hasKey: boolean;
  context: string;
  instructions: string;
  onSave: (data: FormData) => Promise<void>;
}

export function ReplyGuyForm({ enabled, workersEnabled, hasKey, context, instructions, onSave }: ReplyGuyProps) {
  const { demo } = useWorkspace();
  const [active, setActive] = useState(!demo && enabled);
  const [businessContext, setBusinessContext] = useState(context);
  const [customPrompt, setCustomPrompt] = useState(instructions);
  const [apiKey, setApiKey] = useState("");
  const [remove, setRemove] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "error" | "saved">("idle");
  const saving = state === "saving";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    form.set("businessContext", businessContext);
    form.set("customPrompt", customPrompt);
    setState("saving");
    try {
      await onSave(form);
      setApiKey("");
      setRemove(false);
      setState("saved");
    } catch {
      setState("error");
    }
  }

  return (
    <form
      onSubmit={submit}
      onChange={() => setState("idle")}
      className="grid min-w-0 items-start gap-5 xl:grid-cols-[1fr_330px]"
    >
      <div className="panel min-w-0 overflow-hidden">
        <h2 className="flex items-center gap-2.5 border-b border-white/10 px-5 py-4 font-semibold">
          <SlidersHorizontal size={17} className="text-violet-300" /> Reply instructions
        </h2>
        <div className="space-y-6 p-5" inert={saving}>
          <section>
            <h3 className="text-sm font-medium">Business context</h3>
            <p className="muted mb-3 mt-1 text-[13px]">
              Describe your offer, who it serves and what a good next step looks like.
            </p>
            <RichTextEditor
              label="Business context"
              content={businessContext}
              showVariables={false}
              minHeight="115px"
              placeholder="We help independent shops set up online ordering. We offer a 15-minute walkthrough…"
              onChange={(html) => {
                setBusinessContext(html);
                setState("idle");
              }}
            />
          </section>
          <section>
            <h3 className="text-sm font-medium">Voice and guidelines</h3>
            <p className="muted mb-3 mt-1 text-[13px]">
              Set the tone, length and topics that need a human response.
            </p>
            <RichTextEditor
              label="Voice and guidelines"
              content={customPrompt}
              showVariables={false}
              minHeight="115px"
              placeholder="Keep replies under 80 words and ask one question. Refer pricing questions to our team."
              onChange={(html) => {
                setCustomPrompt(html);
                setState("idle");
              }}
            />
          </section>
        </div>
      </div>
      <aside className="space-y-4">
        <div className="panel divide-y divide-white/10">
          <div className="space-y-3 p-5">
            <label className="flex items-center justify-between gap-3 font-semibold">
              <span className="flex items-center gap-2.5">
                <Bot size={19} className="text-violet-300" /> Automatic replies
              </span>
              <span className="relative inline-flex">
                <input
                  type="checkbox"
                  role="switch"
                  name="enabled"
                  checked={active}
                  disabled={demo || saving}
                  className="peer sr-only"
                  onChange={(event) => {
                    setActive(event.target.checked);
                    setRemove(false);
                  }}
                />
                <span className="h-6 w-11 rounded-full bg-white/15 transition-colors after:absolute after:left-1 after:top-1 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-violet-500 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-violet-300 peer-disabled:opacity-50" />
              </span>
            </label>
            <p className="muted text-[13px] leading-relaxed">
              {demo
                ? "You can save instructions in the demo. API keys and sending are disabled."
                : "When enabled, incoming messages go to Anthropic. Claude can send replies without your review."}
            </p>
            {!demo && !workersEnabled && (
              <p className="text-xs text-amber-300">
                Workers are off. Saved settings will apply when workers start.
              </p>
            )}
            {active !== enabled && !demo && workersEnabled && (
              <p className="text-xs text-amber-300">
                {active ? "Save to start automatic replies." : "Save to turn off automatic replies."}
              </p>
            )}
          </div>
          <fieldset className="space-y-2 p-5 text-[13px]" disabled={demo || saving}>
            <label htmlFor="apiKey" className="flex items-center gap-2 font-medium">
              <KeyRound size={15} /> Anthropic API key
            </label>
            <input
              id="apiKey"
              name="apiKey"
              autoComplete="new-password"
              type="password"
              className="field w-full disabled:!opacity-80"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={hasKey ? "Saved · enter a replacement" : "sk-ant-…"}
              disabled={remove}
              required={active && !hasKey}
              pattern="\S+"
            />
            {hasKey && !active && !demo && (
              <label className="flex items-center gap-2 muted">
                <input
                  type="checkbox"
                  checked={remove}
                  onChange={(event) => setRemove(event.target.checked)}
                  name="removeKey"
                />{" "}
                Remove saved key
              </label>
            )}
          </fieldset>
          <div className="space-y-3 p-5">
            <button disabled={saving} className="btn primary w-full" type="submit">
              {state === "saved" ? <Check size={16} /> : <Save size={16} />}
              {saving ? "Saving…" : state === "saved" ? "Changes saved" : "Save changes"}
            </button>
            {state === "error" && (
              <p role="alert" className="text-sm text-rose-300">
                Couldn’t save changes. Your edits are still here. Try again.
              </p>
            )}
          </div>
        </div>
        <div className="muted space-y-3 px-1 text-[13px] leading-relaxed">
          <p className="flex gap-2.5">
            <Clock3 size={16} className="mt-0.5 shrink-0" /> Replies wait for the active campaign’s sending window.
            A valid schedule is required.
          </p>
          <p className="flex gap-2.5">
            <Send size={16} className="mt-0.5 shrink-0" /> A newer message or a change to your reply settings
            cancels a pending reply.
          </p>
        </div>
      </aside>
    </form>
  );
}
