"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCheck,
  CircleCheck,
  Eye,
  Inbox,
  LoaderCircle,
  Mail,
  MailOpen,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import {
  deleteEmailLog,
  deleteLead,
  getThreadMessages,
  markLeadAsRead,
  markLeadAsUnread,
  triggerSync,
  updateLeadStatus,
  type getUniboxThreads,
  type getTemplates,
} from "@/actions";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/Modal";
import { LeadAvatar } from "@/components/LeadAvatar";
import { ReplyComposer } from "@/components/ReplyComposer";
import { replyText } from "@/components/reply-text";
import { useWorkspace } from "@/components/LayoutWrapper";

type Thread = Awaited<ReturnType<typeof getUniboxThreads>>[number];
type Templates = Awaited<ReturnType<typeof getTemplates>>;
type Message = Awaited<ReturnType<typeof getThreadMessages>>[number];
type Filter = "All" | "Unread" | "Resolved";

function refreshUnread() {
  window.dispatchEvent(new Event("darkzbox:inbox"));
}

function setSelection(id?: string) {
  const url = id ? "/unibox?lead=" + encodeURIComponent(id) : "/unibox";
  window.history.replaceState(null, "", url);
}

function formatTime(iso: string, timeZone: string, full = false) {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" });
  const showDate = full || day.format(date) !== day.format(new Date());
  return date.toLocaleString("en-US", {
    timeZone,
    ...(showDate && { month: "short", day: "numeric" }),
    ...((full || !showDate) && { hour: "numeric", minute: "2-digit" }),
  });
}

export function Unibox({ initialThreads, templates }: { initialThreads: Thread[]; templates: Templates }) {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("lead") || params.get("leadId");
  const [threads, setThreads] = useState(initialThreads);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [limit, setLimit] = useState(40);
  const [timeZone, setTimeZone] = useState("UTC");
  const [syncing, startSync] = useTransition();
  const [failure, setFailure] = useState("");
  const [revision, setRevision] = useState(0);
  const { demo } = useWorkspace();

  useEffect(() => setThreads(initialThreads), [initialThreads]);
  useEffect(() => setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  const search = query.trim().toLowerCase();
  const matches = threads.filter((t) => {
    if (filter === "Unread" && t.read) return false;
    if (filter === "Resolved" && t.status !== "COMPLETED") return false;
    return (
      !search ||
      [t.leadName, t.leadEmail, t.leadCompany, t.subject, t.lastMessagePreview].some((value) =>
        value.toLowerCase().includes(search),
      )
    );
  });
  const selected = id ? threads.find((t) => t.id === id) : matches[0];
  const unread = threads.filter((t) => !t.read).length;

  function patch(threadId: string, data: Partial<Thread>) {
    setThreads((all) => all.map((thread) => (thread.id === threadId ? { ...thread, ...data } : thread)));
  }

  async function changeRead(threadId: string, read: boolean) {
    try {
      const result = await (read ? markLeadAsRead(threadId) : markLeadAsUnread(threadId));
      if (!result.success) throw new Error();
      patch(threadId, { read });
      refreshUnread();
    } catch {
      setFailure("Could not update read status.");
    }
  }

  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (id && opened.current !== id && selected && !selected.read) void changeRead(id, true);
    opened.current = id;
  }, [id, selected?.read]);

  function sync() {
    startSync(async () => {
      setFailure("");
      try {
        if (!demo) await triggerSync();
        refreshUnread();
        setRevision((v) => v + 1);
        router.refresh();
      } catch {
        setFailure("Sync failed. Check the connected mailbox and retry.");
      }
    });
  }

  return (
    <div className="flex h-[calc(100dvh-var(--bar))] min-h-[440px] overflow-hidden">
      <aside
        aria-label="Conversations"
        className={cn(
          "w-full min-w-0 flex-col border-white/[.08] bg-[#111115] lg:flex lg:w-[315px] lg:shrink-0 lg:border-r xl:w-[355px]",
          id ? "hidden" : "flex",
        )}
      >
        <div className="border-b border-white/[.08] px-5 pt-5">
          <div className="mb-4 flex items-center justify-between">
            <h1 className="flex items-center gap-2.5 text-[23px] font-semibold tracking-tight">
              Inbox{" "}
              <span className="muted text-sm font-medium tracking-normal">
                {threads.length.toLocaleString("en-US")}
              </span>
            </h1>
            <button
              className="btn icon"
              onClick={sync}
              disabled={syncing}
              title={demo ? "Refresh inbox" : "Sync inbox"}
              aria-label={demo ? "Refresh inbox" : "Sync inbox"}
            >
              <RefreshCw size={15} className={syncing ? "animate-spin" : ""} />
            </button>
          </div>
          <label className="relative block">
            <Search size={16} className="muted pointer-events-none absolute left-3 top-1/2 -mt-2" />
            <input
              className="field w-full !pl-9"
              type="search"
              placeholder="Search conversations"
              aria-label="Search conversations"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(40);
                if (id) setSelection();
              }}
            />
          </label>
          <div className="mt-2 flex gap-5 text-[13px] font-medium">
            {(["All", "Unread", "Resolved"] as const).map((f) => (
              <button
                key={f}
                aria-pressed={f === filter}
                className={cn(
                  "inline-flex items-center gap-1.5 border-b-2 py-3 transition-colors",
                  f === filter
                    ? "border-violet-400 text-violet-300"
                    : "border-transparent text-[#9b9ba9] hover:text-white",
                )}
                onClick={() => {
                  setFilter(f);
                  setLimit(40);
                  if (id) setSelection();
                }}
              >
                {f}
                {f === "Unread" && unread > 0 && (
                  <span className="rounded-md bg-violet-400/15 px-1.5 text-[11px] leading-[18px] text-violet-300">
                    {unread}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        {failure && (
          <p className="m-4 text-sm text-rose-300" role="alert">
            {failure}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto" key={filter + query}>
          {matches.slice(0, limit).map((thread) => (
            <button
              key={thread.id}
              onClick={() => setSelection(thread.id)}
              aria-current={selected?.id === thread.id ? "true" : undefined}
              className={cn(
                "relative flex w-full items-start gap-3 border-b border-white/[.06] px-5 py-[18px] text-left transition-colors",
                selected?.id === thread.id
                  ? "lg:bg-violet-500/[.12] lg:shadow-[inset_3px_0_0_#9572ff]"
                  : "hover:bg-white/[.035]",
              )}
            >
              <span className="relative">
                <LeadAvatar name={thread.leadName} email={thread.leadEmail} />
                {!thread.read && (
                  <span className="absolute -right-0.5 top-0 h-2.5 w-2.5 rounded-full bg-violet-400 ring-2 ring-[#15151b]">
                    <span className="sr-only">Unread</span>
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex-1 truncate text-sm",
                      thread.read ? "font-medium text-zinc-200" : "font-semibold text-white",
                    )}
                  >
                    {thread.leadName}
                  </span>
                  {thread.status === "COMPLETED" && (
                    <CircleCheck size={14} className="text-emerald-300" aria-label="Resolved" />
                  )}
                  <time dateTime={thread.sentAt} className="muted text-[11px]">
                    {formatTime(thread.sentAt, timeZone)}
                  </time>
                </span>
                <span className="mt-1 block truncate text-[13px] text-zinc-300">{thread.subject}</span>
                <span className="muted mt-0.5 block truncate text-xs">{thread.lastMessagePreview}</span>
              </span>
            </button>
          ))}
          {limit < matches.length && (
            <div className="p-4 text-center">
              <button className="btn" onClick={() => setLimit((n) => n + 40)}>
                Show more
              </button>
            </div>
          )}
          {matches.length === 0 && (
            <p className="muted p-8 text-center text-sm">
              {query
                ? "No matches. Try another name or subject."
                : filter === "Unread"
                  ? "You’re all caught up."
                  : filter === "Resolved"
                    ? "No resolved conversations."
                    : "Replies from your leads will appear here."}
            </p>
          )}
        </div>
      </aside>
      <section
        aria-label="Conversation"
        className={cn("min-w-0 flex-1 flex-col lg:flex", id ? "flex" : "hidden")}
      >
        {selected ? (
          <Conversation
            key={selected.id}
            thread={selected}
            templates={templates}
            timeZone={timeZone}
            revision={revision}
            onRead={() => changeRead(selected.id, !selected.read)}
            onStatus={(status) => patch(selected.id, { status })}
            onDelete={() => {
              setThreads((items) => items.filter((t) => t.id !== selected.id));
              refreshUnread();
              setSelection();
              router.refresh();
            }}
          />
        ) : (
          <div className="muted flex h-full flex-col items-center justify-center gap-4 p-8 text-center text-sm">
            <Inbox size={32} />
            {id ? "This conversation is no longer available." : "Choose a conversation to read and reply."}
            {id && (
              <button className="btn" onClick={() => setSelection()}>
                Back to inbox
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Conversation({
  thread,
  templates,
  timeZone,
  revision,
  onRead,
  onStatus,
  onDelete,
}: {
  thread: Thread;
  templates: Templates;
  timeZone: string;
  revision: number;
  onRead: () => Promise<void>;
  onStatus: (status: string) => void;
  onDelete: () => void;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, startTransition] = useTransition();
  const [remove, setRemove] = useState<"thread" | Message | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const resolved = thread.status === "COMPLETED";
  const excluded = !!thread.replyUnavailable;

  useEffect(() => {
    let current = true;
    setError("");
    setLoading(true);
    getThreadMessages(thread.id)
      .then((items) => {
        if (current) setMessages(items);
      })
      .catch(() => {
        if (current) setError("Unable to load this conversation.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [thread.id, thread.sentAt, revision, reload]);

  useEffect(() => {
    const view = scroller.current;
    if (view) view.scrollTop = view.scrollHeight;
  }, [messages]);

  function toggleResolved() {
    startTransition(async () => {
      setError("");
      try {
        const next = resolved ? "REPLIED" : "COMPLETED";
        await updateLeadStatus(thread.id, next);
        onStatus(next);
      } catch {
        setError("Unable to change the conversation status.");
      }
    });
  }

  function confirmDelete() {
    startTransition(async () => {
      setError("");
      try {
        if (remove === "thread") {
          await deleteLead(thread.id);
          onDelete();
        } else if (remove) {
          const result = await deleteEmailLog(remove.id);
          if (!result.success) throw new Error();
          setMessages((all) => all.filter((msg) => msg.id !== remove.id));
          refreshUnread();
          router.refresh();
        }
      } catch {
        setError("Unable to delete. Please try again.");
      } finally {
        setRemove(null);
      }
    });
  }

  return (
    <>
      <header className="shrink-0 border-b border-white/[.08] bg-[#121216] px-4 py-4 sm:px-6 lg:py-5">
        <div className="flex items-center gap-2">
          <button className="btn icon lg:!hidden" aria-label="Back to inbox" onClick={() => setSelection()}>
            <ArrowLeft size={17} />
          </button>
          <h2
            className="line-clamp-2 min-w-0 flex-1 break-words text-base font-semibold leading-snug tracking-tight xl:text-lg"
            title={thread.subject}
          >
            {thread.subject}
          </h2>
          {!excluded && (
            <button
              className="btn max-xl:!px-2.5"
              onClick={toggleResolved}
              disabled={pending}
              title={resolved ? "Reopen" : "Resolve"}
              aria-label={resolved ? "Reopen" : "Resolve"}
            >
              {resolved ? <RotateCcw size={16} /> : <CircleCheck size={16} />}
              <span className="hidden xl:inline">{resolved ? "Reopen" : "Resolve"}</span>
            </button>
          )}
          <button
            className="btn icon"
            onClick={() => startTransition(onRead)}
            disabled={pending}
            title={thread.read ? "Mark unread" : "Mark read"}
            aria-label={thread.read ? "Mark unread" : "Mark read"}
          >
            {thread.read ? <Mail size={16} /> : <MailOpen size={16} />}
          </button>
          <button
            className="btn icon hover:!text-rose-300"
            onClick={() => setRemove("thread")}
            disabled={pending}
            aria-label="Delete conversation"
            title="Delete conversation"
          >
            <Trash2 size={16} />
          </button>
        </div>
        <div className="muted mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="max-w-full truncate" title={thread.leadEmail}>
            {thread.leadEmail}
          </span>
          {thread.leadCompany && thread.leadCompany !== "Unknown Company" && (
            <span className="max-w-full truncate border-l border-white/10 pl-3">{thread.leadCompany}</span>
          )}
          <span className="ml-auto hidden items-center gap-1.5 sm:inline-flex">
            <Eye size={14} />
            {thread.stats.opens} {thread.stats.opens === 1 ? "open" : "opens"}
          </span>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <MousePointerClick size={14} />
            {thread.stats.clicks} {thread.stats.clicks === 1 ? "click" : "clicks"}
          </span>
          {resolved && (
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <CheckCheck size={14} />
              Resolved
            </span>
          )}
        </div>
      </header>
      {error && (
        <div className="mx-5 mt-3 flex items-center gap-3 text-sm text-rose-300" role="alert">
          {error}
          <button className="underline" onClick={() => setReload((n) => n + 1)}>
            Reload
          </button>
        </div>
      )}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6" aria-live="polite">
        {loading && !messages.length && (
          <LoaderCircle className="muted mx-auto mt-8 animate-spin" size={20} aria-label="Loading messages" />
        )}
        {messages.map((msg) => {
          const ours = msg.sender === "us";
          return (
            <article
              key={msg.id}
              className="group flex items-start gap-3 border-b border-white/[.07] py-5 last:border-0 xl:py-6"
            >
              {ours ? (
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white">
                  <ArrowUpRight size={18} />
                </span>
              ) : (
                <LeadAvatar name={thread.leadName} email={thread.leadEmail} />
              )}
              <div className="min-w-0 flex-1">
                <header className="mb-2 flex items-center gap-2">
                  <h3 className="flex-1 truncate text-sm font-semibold">{ours ? "You" : thread.leadName}</h3>
                  <time className="muted text-[11px] sm:text-xs" dateTime={msg.fullDate}>
                    {formatTime(msg.fullDate, timeZone, true)}
                  </time>
                  <button
                    title="Delete message"
                    aria-label="Delete message"
                    onClick={() => setRemove(msg)}
                    className="muted p-1 hover:!text-rose-300 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                  >
                    <Trash2 size={14} />
                  </button>
                </header>
                <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.75] text-zinc-300">
                  {ours ? replyText(msg.content) : msg.content}
                  {msg.legacy &&
                    ((ours && msg.content.length === 100) || (!ours && msg.content.length === 200)) && (
                      <span className="muted">…</span>
                    )}
                </p>
              </div>
            </article>
          );
        })}
      </div>
      {excluded ? (
        <p className="muted border-t border-white/10 p-5 text-sm">{thread.replyUnavailable}</p>
      ) : (
        <ReplyComposer
          thread={thread}
          templates={templates}
          onSent={() => {
            if (!thread.read) void onRead();
            setReload((n) => n + 1);
          }}
        />
      )}
      {remove && (
        <Modal
          title={remove === "thread" ? "Delete conversation and lead?" : "Delete message?"}
          onClose={() => {
            if (!pending) setRemove(null);
          }}
        >
          <p className="muted break-words text-sm leading-6">
            {remove === "thread"
              ? `This removes ${thread.leadEmail} from its campaign and the inbox. The email logs are retained.`
              : "This removes the message log from darkzBOX. The original email stays in your mailbox."}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn" disabled={pending} onClick={() => setRemove(null)}>
              Cancel
            </button>
            <button className="btn danger" disabled={pending} onClick={confirmDelete}>
              {remove === "thread" ? "Delete lead" : "Delete message"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
