"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Settings2,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  addLeadsToGroup,
  createSenderCampaign,
  createSenderLeadGroup,
  createSenderTemplate,
  deleteSenderCampaign,
  deleteSenderLeadGroup,
  deleteSenderTemplate,
  getSenderCampaignStatus,
  getSenderLeadGroupLeads,
  pauseSenderCampaign,
  removeSenderLead,
  startSenderCampaign,
  updateSenderTemplate,
  type getSenderCampaigns,
  type getSenderLeadGroups,
  type getSenderTemplates,
} from "@/actions/sender";
import { useWorkspace } from "@/components/LayoutWrapper";
import { Modal } from "@/components/Modal";
import { RichTextEditor } from "@/components/RichTextEditor";
import { downloadLeadTemplate, parseLeadCsv } from "@/components/lead-csv";
import { replyText } from "@/components/reply-text";
import { personalize } from "@/lib/sender-template";
import { cn } from "@/lib/utils";

type Template = Awaited<ReturnType<typeof getSenderTemplates>>[number];
type Campaign = Awaited<ReturnType<typeof getSenderCampaigns>>[number];
type Group = Awaited<ReturnType<typeof getSenderLeadGroups>>[number];
type SenderProps = {
  campaigns: Campaign[];
  groups: Group[];
  templates: Template[];
  configured: boolean;
  workerEnabled: boolean;
  limitReached: boolean;
};

const tabs = [
  { key: "templates", label: "Templates", icon: FileText },
  { key: "groups", label: "Lead groups", icon: Users },
  { key: "campaigns", label: "Campaigns", icon: Send },
] as const;

function Empty({ children }: { children: ReactNode }) {
  return <div className="muted px-4 py-14 text-center text-sm">{children}</div>;
}

function ErrorText({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="text-sm text-rose-300" role="alert">
      {message}
    </p>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="relative w-full sm:max-w-xs">
      <Search size={15} className="muted absolute left-3 top-1/2 -translate-y-1/2" />
      <input
        type="search"
        className="field w-full !pl-9"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function ActionForm({
  children,
  close,
  submit,
  action,
  errorMessage,
  danger,
  disabled,
}: {
  children: ReactNode;
  close: () => void;
  submit: (form: FormData) => Promise<unknown>;
  action: string;
  errorMessage: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setError("");
    try {
      await submit(new FormData(event.currentTarget));
      router.refresh();
      close();
    } catch {
      setError(errorMessage);
      setBusy(false);
    }
  }

  return (
    <form className="space-y-5 text-sm [&_.field]:mt-1.5 [&_.field]:w-full" onSubmit={handleSubmit}>
      <div className="space-y-4 [overflow-wrap:anywhere]" inert={busy}>
        {children}
      </div>
      <ErrorText message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className={cn("btn", danger ? "danger" : "primary")}
          disabled={busy || disabled}
        >
          {busy ? "Working…" : action}
        </button>
      </div>
    </form>
  );
}

function DeleteButton({
  title,
  message,
  remove,
}: {
  title: string;
  message: string;
  remove: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn icon shrink-0" title={title} aria-label={title} onClick={() => setOpen(true)}>
        <Trash2 size={15} />
      </button>
      {open && (
        <Modal title={title + "?"} onClose={() => setOpen(false)}>
          <ActionForm
            close={() => setOpen(false)}
            submit={remove}
            action="Delete"
            danger
            errorMessage="Couldn’t delete this item. If it’s used by a campaign, remove that campaign first."
          >
            <p className="muted leading-relaxed">{message}</p>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}

export function Sender(props: SenderProps) {
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("templates");

  return (
    <div className="page min-w-0 space-y-6">
      <header className="page-head">
        <div>
          <h1>Sender</h1>
          <p>
            Send a single email to a lead group. For follow-ups, use{" "}
            <Link href="/campaigns" className="text-violet-300 hover:underline">
              Campaigns
            </Link>
            .
          </p>
        </div>
        <Link href="/settings#sender" className="btn">
          <Settings2 size={16} /> SMTP settings
        </Link>
      </header>
      <nav aria-label="Sender" className="flex gap-4 border-b border-white/10 sm:gap-7">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => setTab(key)}
            className={cn(
              "flex items-center gap-2 border-b-2 pb-3 text-[13px] font-medium sm:text-sm",
              tab === key
                ? "border-violet-400 text-violet-300"
                : "border-transparent text-zinc-400 hover:text-white",
            )}
          >
            <Icon className="hidden sm:block" size={16} /> {label}
            <span className="hidden rounded-md bg-white/5 px-1.5 py-0.5 text-xs sm:block">
              {props[key].length}
            </span>
          </button>
        ))}
      </nav>
      {tab === "templates" && <Templates templates={props.templates} />}
      {tab === "groups" && <Groups groups={props.groups} />}
      {tab === "campaigns" && <Campaigns {...props} />}
    </div>
  );
}

function Templates({ templates }: Pick<SenderProps, "templates">) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const filtered = templates.filter((t) =>
    (t.name + " " + t.subject).toLowerCase().includes(search.toLowerCase().trim()),
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchField value={search} onChange={setSearch} placeholder="Search templates" />
        <button className="btn primary" onClick={() => setEditing("new")}>
          <Plus size={16} /> New template
        </button>
      </div>
      <div className="panel divide-y divide-white/[.07]">
        {filtered.map((t) => (
          <div key={t.id} className="flex items-center gap-2 p-4 sm:gap-3 sm:px-5">
            <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-400/10 text-violet-300 sm:grid">
              <FileText size={18} />
            </span>
            <button className="min-w-0 flex-1 text-left hover:text-violet-300" onClick={() => setEditing(t)}>
              <span className="block truncate text-sm font-medium">{t.name}</span>
              <span className="muted mt-1 block truncate text-[13px]">{t.subject}</span>
            </button>
            <button
              className="btn icon"
              title="Edit template"
              aria-label={"Edit " + t.name}
              onClick={() => setEditing(t)}
            >
              <Pencil size={15} />
            </button>
            <DeleteButton
              title="Delete template"
              message={"Permanently delete “" + t.name + "” from your library?"}
              remove={() => deleteSenderTemplate(t.id)}
            />
          </div>
        ))}
        {!filtered.length && (
          <Empty>
            {templates.length
              ? "No matching templates."
              : "Create a template to reuse its subject and message in one-time campaigns."}
          </Empty>
        )}
      </div>
      {editing && (
        <TemplateEditor template={editing === "new" ? null : editing} close={() => setEditing(null)} />
      )}
    </section>
  );
}

const sampleContact = {
  firstName: "Avery",
  lastName: "Miller",
  company: "Orbit Studio",
  email: "avery@example.com",
};

function TemplateEditor({ template, close }: { template: Template | null; close: () => void }) {
  const [preview, setPreview] = useState(false);
  const [body, setBody] = useState(template?.body || "");
  const [name, setName] = useState(template?.name || "");
  const [subject, setSubject] = useState(template?.subject || "");
  const data = { name: name.trim(), subject: subject.trim(), body };

  return (
    <Modal title={template ? "Edit template" : "New template"} onClose={close} className="max-w-2xl">
      <ActionForm
        close={close}
        submit={() => (template ? updateSenderTemplate(template.id, data) : createSenderTemplate(data))}
        action="Save template"
        errorMessage="Couldn’t save this template. Try again."
        disabled={!data.name || !data.subject || !replyText(body)}
      >
        <label className="block">
          Template name
          <input
            className="field"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Event invitation"
          />
        </label>
        <label className="block">
          Subject
          <input
            className="field"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="A seat for {{firstName}}"
          />
        </label>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p>Message</p>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-violet-300 hover:bg-violet-400/10"
              onClick={() => setPreview(!preview)}
            >
              {preview ? (
                <>
                  <Pencil size={14} /> Edit message
                </>
              ) : (
                <>
                  <Eye size={15} /> Preview
                </>
              )}
            </button>
          </div>
          {preview && (
            <div className="min-h-56 rounded-xl border border-white/10 bg-black/20 p-4 leading-relaxed">
              <p className="muted text-xs">
                Sample recipient · {sampleContact.firstName} {sampleContact.lastName} · {sampleContact.email}
              </p>
              <p className="mt-2 border-b border-white/10 pb-3 font-semibold">
                {personalize(subject, sampleContact) || "No subject"}
              </p>
              <p className="mt-3 whitespace-pre-wrap text-zinc-300">
                {personalize(replyText(body), sampleContact) || "Your message is empty."}
              </p>
            </div>
          )}
          <div hidden={preview}>
            <RichTextEditor
              content={body}
              onChange={setBody}
              minHeight="160px"
              placeholder="Hi {{firstName}}, …"
              variables={[
                { label: "First name", value: "{{firstName}}" },
                { label: "Last name", value: "{{lastName}}" },
                { label: "Company", value: "{{company}}" },
                { label: "Email", value: "{{email}}" },
              ]}
            />
          </div>
          <p className="muted mt-2 text-xs">
            {preview
              ? "This plain-text preview uses sample data. Sending preserves the original HTML."
              : "Personalize the subject or message with {{firstName}}, {{lastName}}, {{company}} or {{email}}."}
          </p>
        </div>
      </ActionForm>
    </Modal>
  );
}

function Groups({ groups }: Pick<SenderProps, "groups">) {
  const [selected, setSelected] = useState("");
  const [creating, setCreating] = useState(false);
  const active = groups.find((g) => g.id === selected) ?? groups[0];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(230px,30%)_minmax(0,1fr)]">
      <section className="panel min-w-0 divide-y divide-white/10">
        <header className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h2 className="text-sm font-semibold">Lead groups</h2>
          <button className="btn primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> New group
          </button>
        </header>
        <div className="max-h-64 overflow-y-auto p-2 lg:max-h-[32rem]">
          {groups.map((g) => (
            <div
              key={g.id}
              className={cn(
                "flex items-center gap-2 rounded-lg px-2.5",
                active?.id === g.id ? "bg-violet-400/10 text-violet-200" : "hover:bg-white/5",
              )}
            >
              <button
                className="min-w-0 flex-1 py-3 text-left"
                aria-pressed={active?.id === g.id}
                onClick={() => setSelected(g.id)}
              >
                <span className="block truncate text-sm font-medium">{g.name}</span>
                <span className="muted mt-1 block text-xs">
                  {g._count.leads} {g._count.leads === 1 ? "lead" : "leads"}
                </span>
              </button>
              <DeleteButton
                title="Delete group"
                message={"Delete “" + g.name + "” and all its leads? This cannot be undone."}
                remove={() => deleteSenderLeadGroup(g.id)}
              />
            </div>
          ))}
          {!groups.length && <Empty>Create a group to import leads.</Empty>}
        </div>
      </section>
      {creating && (
        <Modal title="New lead group" onClose={() => setCreating(false)}>
          <ActionForm
            close={() => setCreating(false)}
            action="Create group"
            errorMessage="Couldn’t create this group. Try again."
            submit={async (form) => {
              const created = await createSenderLeadGroup(String(form.get("name")).trim());
              setSelected(created.id);
            }}
          >
            <label className="block">
              Group name
              <input
                className="field"
                name="name"
                pattern=".*\S.*"
                placeholder="Webinar attendees"
                required
              />
            </label>
          </ActionForm>
        </Modal>
      )}
      {active ? (
        <GroupLeads key={active.id} group={active} />
      ) : (
        <div className="panel">
          <Empty>
            Upload email, first name, last name and company columns.
            <br />
            <button className="btn mt-4" onClick={() => downloadLeadTemplate()}>
              <Download size={15} /> Sample CSV
            </button>
          </Empty>
        </div>
      )}
    </div>
  );
}

function GroupLeads({ group }: { group: Group }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Awaited<ReturnType<typeof getSenderLeadGroupLeads>> | null>(null);
  const [preview, setPreview] = useState<ReturnType<typeof parseLeadCsv> | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setData(null);
    setLoadFailed(false);
    getSenderLeadGroupLeads(group.id, page, 50)
      .then((result) => {
        if (!current) return;
        if (page > 1 && page > result.totalPages) setPage(Math.max(1, result.totalPages));
        else setData(result);
      })
      .catch(() => {
        if (current) setLoadFailed(true);
      });
    return () => {
      current = false;
    };
  }, [group.id, page, revision]);

  async function read(file: File) {
    setError("");
    setNotice("");
    try {
      const parsed = parseLeadCsv(await file.text());
      if (!parsed.entries.length) throw new Error("No valid email addresses found in this file.");
      setPreview(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t read this file.");
    }
  }

  async function upload() {
    if (!preview) return;
    let added = 0,
      skipped = 0;
    for (let i = 0; i < preview.entries.length; i += 100) {
      const batch = preview.entries
        .slice(i, i + 100)
        .map(({ companyName, ...lead }) => ({ ...lead, company: companyName }));
      const result = await addLeadsToGroup(group.id, batch);
      added += result.added;
      skipped += result.skipped;
    }
    setNotice("Added " + added + (skipped ? " · " + skipped + " skipped" : ""));
    setPage(1);
    setRevision((n) => n + 1);
  }

  return (
    <section className="panel min-w-0 divide-y divide-white/10">
      <header className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h2 className="min-w-0 truncate font-semibold">{group.name}</h2>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => downloadLeadTemplate()}>
            <Download size={15} /> Sample CSV
          </button>
          <label className="btn primary cursor-pointer focus-within:ring-2 focus-within:ring-violet-300">
            <Upload size={15} /> Upload CSV
            <input
              type="file"
              accept=".csv,.txt"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void read(file);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </header>
      {preview && (
        <Modal title="Review import" onClose={() => setPreview(null)}>
          <ActionForm
            close={() => setPreview(null)}
            submit={upload}
            action="Import leads"
            errorMessage="Import interrupted. Some rows may already be saved. Retry to add the rest."
          >
            <p>
              Add {preview.entries.length} valid addresses to <strong>{group.name}</strong>?
            </p>
            <p className="muted">
              {preview.invalid} invalid · {preview.duplicates}{" "}
              {preview.duplicates === 1 ? "duplicate" : "duplicates"} in this file. Existing addresses will be
              skipped.
            </p>
            <ul className="max-h-44 divide-y divide-white/10 overflow-auto rounded-lg border border-white/10">
              {preview.entries.slice(0, 5).map((lead) => (
                <li key={lead.email} className="p-2.5">
                  {lead.email} <span className="muted">{lead.companyName}</span>
                </li>
              ))}
            </ul>
          </ActionForm>
        </Modal>
      )}
      {error && (
        <div className="p-4">
          <ErrorText message={error} />
        </div>
      )}
      {notice && (
        <p className="p-4 text-sm text-emerald-300" role="status">
          {notice}
        </p>
      )}
      {loadFailed ? (
        <Empty>
          <button className="btn" onClick={() => setRevision((n) => n + 1)}>
            Retry loading leads
          </button>
        </Empty>
      ) : !data ? (
        <Empty>Loading leads…</Empty>
      ) : !data.total ? (
        <Empty>Upload a CSV to add contacts to this group.</Empty>
      ) : (
        <div className="max-h-[28rem] divide-y divide-white/[.06] overflow-y-auto">
          {data.leads.map((lead) => (
            <div key={lead.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm">{lead.email}</p>
                <p className="muted mt-1 truncate text-xs">
                  {[[lead.firstName, lead.lastName].filter(Boolean).join(" "), lead.company]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <DeleteButton
                title="Remove lead"
                message={"Remove " + lead.email + " from this group?"}
                remove={async () => {
                  await removeSenderLead(lead.id);
                  setRevision((n) => n + 1);
                  setNotice("");
                }}
              />
            </div>
          ))}
        </div>
      )}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between p-4">
          <span className="muted text-xs">
            Page {page} of {data.totalPages}
          </span>
          <div className="flex gap-2">
            <button
              className="btn icon"
              aria-label="Previous page"
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              className="btn icon"
              aria-label="Next page"
              onClick={() => setPage(page + 1)}
              disabled={page === data.totalPages}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
const statusStyle: Record<string, string> = {
  RUNNING: "bg-emerald-400/10 text-emerald-300",
  PENDING: "bg-zinc-400/10 text-zinc-300",
  PAUSED: "bg-amber-400/10 text-amber-300",
  COMPLETED: "bg-violet-400/10 text-violet-300",
  FAILED: "bg-rose-400/10 text-rose-300",
};

function Campaigns({ campaigns, templates, groups, configured, workerEnabled, limitReached }: SenderProps) {
  const { demo } = useWorkspace();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [details, setDetails] = useState<Campaign | null>(null);
  const [changing, setChanging] = useState<Campaign | null>(null);
  const running = campaigns.some((c) => c.status === "RUNNING" || c.inFlight);
  const ready = templates.length > 0 && groups.some((g) => g._count.leads > 0);
  const filtered = campaigns.filter((c) =>
    [c.name, c.template.name, c.leadGroup.name].some((name) =>
      name.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );

  useEffect(() => {
    if (!running || demo) return;
    const interval = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 5000);
    return () => clearInterval(interval);
  }, [running, demo, router]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchField value={search} onChange={setSearch} placeholder="Search one-time campaigns" />
        <button className="btn primary" disabled={!ready} onClick={() => setCreating(true)}>
          <Plus size={16} /> New campaign
        </button>
      </div>
      <p className="muted text-[13px]">
        {demo ? (
          "You can create campaigns here. Sending is disabled in the demo."
        ) : !workerEnabled ? (
          "Delivery is disabled. Enable background workers on the server before sending."
        ) : !configured ? (
          <Link href="/settings#sender" className="text-violet-300 hover:underline">
            Set up Sender SMTP to enable sending.
          </Link>
        ) : limitReached ? (
          "Daily limit reached. Running campaigns will continue after midnight UTC."
        ) : !ready ? (
          "Create a template and add leads to a group before creating a campaign."
        ) : (
          "Sender checks the blocklist, unsubscribes and bounces before each delivery."
        )}
      </p>
      <div className="panel divide-y divide-white/[.07]">
        {filtered.map((c) => {
          const processed = c.sentCount + c.failedCount + c.skippedCount;
          const progress = c.totalLeads ? Math.min(100, (processed / c.totalLeads) * 100) : 0;
          const canStart = c.status === "PENDING" || c.status === "PAUSED";
          return (
            <div
              key={c.id}
              className="grid items-center gap-4 p-4 sm:px-5 xl:grid-cols-[minmax(0,1fr)_200px_260px]"
            >
              <button className="group min-w-0 text-left" onClick={() => setDetails(c)}>
                <span className="flex items-center gap-2 text-sm font-medium group-hover:text-violet-300">
                  <span className="truncate">{c.name}</span>
                  <ArrowRight size={14} className="muted shrink-0" />
                </span>
                <span className="muted mt-1 block truncate text-[13px]">
                  {c.template.name} · {c.leadGroup.name}
                </span>
              </button>
              <div>
                <p className="muted mb-2 text-xs">
                  {processed} of {c.totalLeads} processed
                  {c.failedCount > 0 && <span className="text-rose-300"> · {c.failedCount} failed</span>}
                  {c.skippedCount > 0 && <span> · {c.skippedCount} skipped</span>}
                </p>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-violet-400" style={{ width: progress + "%" }} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "mr-auto rounded-full px-2.5 py-1 text-xs font-medium capitalize",
                    statusStyle[c.status],
                  )}
                >
                  {c.status.toLowerCase()}
                </span>
                {canStart && (
                  <button
                    className="btn"
                    disabled={demo || !configured || !workerEnabled}
                    onClick={() => setChanging(c)}
                  >
                    <Play size={14} />
                    {c.status === "PAUSED" ? "Resume" : "Start"}
                  </button>
                )}
                {c.status === "RUNNING" ? (
                  <button className="btn" disabled={demo} onClick={() => setChanging(c)}>
                    <Pause size={14} /> Pause
                  </button>
                ) : c.inFlight ? (
                  <span className="muted text-xs">Finishing delivery…</span>
                ) : (
                  <DeleteButton
                    title="Delete campaign"
                    message={
                      "Delete “" +
                      c.name +
                      "” and its delivery logs? The template and lead group will remain."
                    }
                    remove={() => deleteSenderCampaign(c.id)}
                  />
                )}
              </div>
            </div>
          );
        })}
        {!filtered.length && (
          <Empty>
            {campaigns.length
              ? "No matching campaigns."
              : "Your one-time campaigns and delivery logs will appear here."}
          </Empty>
        )}
      </div>
      {details && (
        <DeliveryLogs
          campaign={campaigns.find((c) => c.id === details.id) ?? details}
          close={() => setDetails(null)}
        />
      )}
      {changing && (
        <Modal
          title={changing.status === "RUNNING" ? "Pause campaign?" : "Start sending?"}
          onClose={() => setChanging(null)}
        >
          <ActionForm
            close={() => setChanging(null)}
            submit={() =>
              changing.status === "RUNNING"
                ? pauseSenderCampaign(changing.id)
                : startSenderCampaign(changing.id)
            }
            action={changing.status === "RUNNING" ? "Pause" : "Start sending"}
            errorMessage="Couldn’t change this campaign. Check the campaign status, recipients and SMTP settings."
          >
            <p className="muted leading-relaxed">
              {changing.status === "RUNNING" ? (
                "The message already in progress may still go out. Sender will pause before the next recipient."
              ) : (
                <>
                  {changing.status === "PAUSED" ? (
                    "Resume with the original message and remaining recipients. Sender skips removed leads and never retries previous attempts."
                  ) : (
                    <>
                      Send <strong>{changing.template.name}</strong> to the current members of{" "}
                      <strong>{changing.leadGroup.name}</strong>? Later template edits and new leads won’t
                      affect this campaign.
                    </>
                  )}
                </>
              )}
            </p>
          </ActionForm>
        </Modal>
      )}
      {creating && (
        <Modal title="New one-time campaign" onClose={() => setCreating(false)}>
          <ActionForm
            close={() => setCreating(false)}
            action="Create campaign"
            errorMessage="Couldn’t create this campaign. Try again."
            submit={(form) =>
              createSenderCampaign({
                name: String(form.get("name")).trim(),
                templateId: String(form.get("templateId")),
                leadGroupId: String(form.get("groupId")),
              })
            }
          >
            <label className="block">
              Campaign name
              <input
                className="field"
                name="name"
                required
                pattern=".*\S.*"
                placeholder="Spring invitation"
              />
            </label>
            <label className="block">
              Template
              <select className="field" name="templateId" defaultValue="" required>
                <option value="" disabled>
                  Choose a template
                </option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Lead group
              <select className="field" name="groupId" defaultValue="" required>
                <option value="" disabled>
                  Choose a lead group
                </option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id} disabled={!g._count.leads}>
                    {g.name} ({g._count.leads})
                  </option>
                ))}
              </select>
            </label>
            <p className="muted text-[13px]">This creates a pending campaign. You choose when to start it.</p>
          </ActionForm>
        </Modal>
      )}
    </section>
  );
}

function DeliveryLogs({ campaign, close }: { campaign: Campaign; close: () => void }) {
  const [details, setDetails] = useState<Awaited<ReturnType<typeof getSenderCampaignStatus>>>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    getSenderCampaignStatus(campaign.id)
      .then((data) => {
        if (!current) return;
        if (data) setDetails(data);
        else setError("This campaign is no longer available.");
      })
      .catch(() => {
        if (current) setError("Couldn’t load campaign details. Close and try again.");
      });
    return () => {
      current = false;
    };
  }, [
    campaign.id,
    campaign.status,
    campaign.sentCount,
    campaign.skippedCount,
    campaign.failedCount,
    campaign.inFlight,
  ]);

  return (
    <Modal title={campaign.name} onClose={close} className="max-w-xl [overflow-wrap:anywhere]">
      {error ? (
        <ErrorText message={error} />
      ) : !details ? (
        <Empty>Loading campaign…</Empty>
      ) : (
        <div className="space-y-5 text-sm">
          <div className="flex gap-2 text-zinc-300">
            <Mail size={16} className="mt-0.5 shrink-0" />
            {details.subjectSnapshot ?? details.template.subject}
          </div>
          <dl className="grid grid-cols-4 divide-x divide-white/10 rounded-lg bg-white/[.035] py-4 text-center">
            {[
              ["Leads", details.totalLeads],
              ["Sent", details.sentCount],
              ["Failed", details.failedCount],
              ["Skipped", details.skippedCount],
            ].map(([name, count]) => (
              <div key={name}>
                <dt className="muted text-xs">{name}</dt>
                <dd className="mt-1 text-lg font-semibold">{count}</dd>
              </div>
            ))}
          </dl>
          {details.lastError && <ErrorText message={details.lastError} />}
          <div>
            <h3 className="mb-2 font-medium">
              Latest delivery logs <span className="muted text-xs">· up to 100</span>
            </h3>
            <ul className="max-h-72 divide-y divide-white/10 overflow-y-auto">
              {details.logs.map((log) => (
                <li key={log.id} className="flex flex-wrap items-center gap-2 py-3 text-[13px]">
                  {log.status === "SENT" ? (
                    <Check size={15} aria-label="Sent" className="text-emerald-300" />
                  ) : log.status === "FAILED" ? (
                    <X size={15} aria-label="Failed" className="text-rose-300" />
                  ) : (
                    <span className="muted text-xs">{log.status === "SKIPPED" ? "Skipped" : "Sending"}</span>
                  )}
                  {log.email}
                  <time className="muted ml-auto text-xs">{new Date(log.sentAt).toLocaleString()}</time>
                  {log.error && <p className="muted w-full text-xs">{log.error}</p>}
                </li>
              ))}
              {!details.logs.length && <li className="muted py-4">No delivery attempts yet.</li>}
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}
