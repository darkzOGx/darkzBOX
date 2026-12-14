"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, FileText, LoaderCircle, Send, Trash2 } from "lucide-react";
import { deleteTemplate, saveTemplate, sendReply, type getTemplates, type getUniboxThreads } from "@/actions";
import { useWorkspace } from "@/components/LayoutWrapper";
import { Modal } from "@/components/Modal";
import { RichTextEditor } from "@/components/RichTextEditor";
import { replyText } from "@/components/reply-text";
import { replaceVariables } from "@/lib/spintax";

type Template = Awaited<ReturnType<typeof getTemplates>>[number];
type Thread = Awaited<ReturnType<typeof getUniboxThreads>>[number];

function personalTemplate(content: string, thread: Thread) {
  const escape = (value?: string | null) =>
    (value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  return replaceVariables(content, {
    firstName: escape(thread.firstName),
    lastName: escape(thread.lastName),
    email: escape(thread.leadEmail),
    companyName: escape(thread.leadCompany === "Unknown Company" ? "" : thread.leadCompany),
  });
}

export function ReplyComposer({
  thread,
  templates,
  onSent,
}: {
  thread: Thread;
  templates: Template[];
  onSent: () => void;
}) {
  const { demo, name } = useWorkspace();
  const router = useRouter();
  const draftKey = ["darkzbox", "draft", demo ? "demo" : "live", name, thread.id].join(":");
  const [reply, setReply] = useState("");
  const [library, setLibrary] = useState(templates);
  const [modal, setModal] = useState<"library" | "save" | Template | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(true);
  const hasContent = !!replyText(reply);

  useEffect(() => setLibrary(templates), [templates]);

  useEffect(() => {
    try {
      setReply(sessionStorage.getItem(draftKey) ?? "");
    } catch {
      setSaved(false);
    }
  }, [draftKey]);

  function edit(html: string) {
    setReply(html);
    setError("");
    try {
      if (replyText(html)) sessionStorage.setItem(draftKey, html);
      else sessionStorage.removeItem(draftKey);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }

  async function send() {
    if (pending || !hasContent) return;
    setPending(true);
    setError("");
    try {
      const subject = /^re:/i.test(thread.subject) ? thread.subject : "Re: " + thread.subject;
      await sendReply(thread.id, reply, { subject });
      edit("");
      onSent();
    } catch {
      setError(
        "Delivery unconfirmed. Check your Sent folder, connection and daily limit before trying again.",
      );
    } finally {
      setPending(false);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const templateName = String(new FormData(event.currentTarget).get("name") || "").trim();
    if (!templateName) {
      setError("Enter a template name.");
      return;
    }
    setPending(true);
    try {
      const item = await saveTemplate(templateName, reply);
      setLibrary((items) => [item, ...items]);
      router.refresh();
      close();
    } catch {
      setError("Could not save the template.");
    } finally {
      setPending(false);
    }
  }

  async function remove(item: Template) {
    setPending(true);
    setError("");
    try {
      await deleteTemplate(item.id);
      setLibrary((items) => items.filter((t) => t.id !== item.id));
      router.refresh();
      setModal("library");
    } catch {
      setError("Could not remove the template.");
    } finally {
      setPending(false);
    }
  }

  function close() {
    setModal(null);
    setError("");
  }

  return (
    <div className="max-h-[50%] shrink-0 overflow-y-auto px-4 pb-4 pt-2 sm:px-6 sm:pb-6">
      <div inert={pending && !modal} className="panel overflow-hidden focus-within:border-violet-400/60">
        <RichTextEditor
          content={reply}
          onChange={edit}
          placeholder={"Reply to " + thread.leadName + "…"}
          minHeight="70px"
          label="Reply"
          showVariables={false}
          className="rounded-none border-0 bg-transparent [&>div:last-child]:max-h-[20dvh] [&>div:last-child]:overflow-y-auto"
        />
        {error && !modal && (
          <p className="px-3 pb-2 text-xs text-rose-300" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-white/[.07] px-2.5 py-2.5 sm:px-3.5">
          <button
            className="btn max-sm:!px-2"
            aria-label="Reply templates"
            title="Reply templates"
            onClick={() => {
              setError("");
              setModal("library");
            }}
          >
            <FileText size={15} />
            <span className="hidden sm:inline">Templates</span>
          </button>
          <button
            className="btn icon"
            disabled={!hasContent}
            aria-label="Save as template"
            title="Save as template"
            onClick={() => {
              setError("");
              setModal("save");
            }}
          >
            <BookmarkPlus size={16} />
          </button>
          {hasContent && (
            <span className="muted hidden text-[11px] xl:inline">
              {saved ? "Draft saved in this tab" : "Draft not saved"}
            </span>
          )}
          <button className="btn primary ml-auto" disabled={!hasContent || pending} onClick={send}>
            {pending && !modal ? <LoaderCircle className="animate-spin" size={15} /> : <Send size={15} />}
            {demo ? "Simulate reply" : "Send reply"}
          </button>
        </div>
      </div>
      {modal && (
        <Modal
          title={
            modal === "library"
              ? "Reply templates"
              : modal === "save"
                ? "Save as template"
                : "Delete template?"
          }
          onClose={() => {
            if (!pending) close();
          }}
        >
          {modal === "library" ? (
            <div className="space-y-2">
              {!library.length ? (
                <p className="muted text-sm">Write a reply and choose “Save as template” to reuse it here.</p>
              ) : (
                <p className="muted pb-2 text-sm">
                  Choose a template to {hasContent ? "append it to your draft." : "start a reply."}
                </p>
              )}
              {library.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 hover:bg-white/[.03]"
                >
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      edit((hasContent ? reply : "") + personalTemplate(item.content, thread));
                      close();
                    }}
                  >
                    <span className="block truncate text-sm font-medium">{item.name}</span>
                    <span className="muted block truncate text-xs">
                      {replyText(personalTemplate(item.content, thread))}
                    </span>
                  </button>
                  <button
                    className="btn icon hover:!text-rose-300"
                    aria-label={"Delete " + item.name}
                    onClick={() => setModal(item)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          ) : modal === "save" ? (
            <form onSubmit={save}>
              <label className="block text-sm">
                Template name
                <input
                  className="field mt-1.5 w-full"
                  name="name"
                  autoFocus
                  required
                  placeholder="e.g. Meeting follow-up"
                />
              </label>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" className="btn" disabled={pending} onClick={close}>
                  Cancel
                </button>
                <button type="submit" className="btn primary" disabled={pending}>
                  Save template
                </button>
              </div>
            </form>
          ) : (
            <>
              <p className="muted break-words text-sm">Remove “{modal.name}” from the workspace?</p>
              <div className="mt-5 flex justify-end gap-2">
                <button className="btn" disabled={pending} onClick={() => setModal("library")}>
                  Cancel
                </button>
                <button className="btn danger" disabled={pending} onClick={() => remove(modal)}>
                  Delete template
                </button>
              </div>
            </>
          )}
          {error && (
            <p className="mt-3 text-sm text-rose-300" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
