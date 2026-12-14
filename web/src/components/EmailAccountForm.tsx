"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, Inbox, Mail, MailPlus, Plus, Send, Trash2 } from "lucide-react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { addEmailAccount, disconnectEmailAccount } from "@/actions";
import { useWorkspace } from "@/components/LayoutWrapper";
import { Modal } from "@/components/Modal";

const PROVIDERS = {
  GMAIL: {
    name: "Gmail / Workspace",
    smtp: "smtp.gmail.com",
    imap: "imap.gmail.com",
    domains: ["gmail.com", "googlemail.com"],
  },
  OUTLOOK: {
    name: "Outlook / Office 365",
    smtp: "smtp.office365.com",
    imap: "outlook.office365.com",
    domains: ["outlook.com", "hotmail.com", "live.com"],
  },
  YAHOO: {
    name: "Yahoo Mail",
    smtp: "smtp.mail.yahoo.com",
    imap: "imap.mail.yahoo.com",
    domains: ["yahoo.com"],
  },
  ZOHO: { name: "Zoho Mail", smtp: "smtp.zoho.com", imap: "imap.zoho.com", domains: ["zoho.com"] },
  ICLOUD: {
    name: "iCloud Mail",
    smtp: "smtp.mail.me.com",
    imap: "imap.mail.me.com",
    domains: ["icloud.com", "me.com"],
  },
};

type Account = { id: string; email: string; name: string | null; provider: string; dailyLimit: number };

export function EmailAccountForm({
  accounts,
  googleEnabled,
}: {
  accounts: Account[];
  googleEnabled: boolean;
}) {
  const { demo } = useWorkspace();
  const router = useRouter();
  const mailbox = useSearchParams().get("mailbox");
  const [open, setOpen] = useState<"add" | Account | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function close() {
    setOpen(null);
    setError("");
  }

  async function remove(account: Account) {
    if (demo || pending) return;
    setPending(true);
    setError("");
    try {
      await disconnectEmailAccount(account.id);
      close();
      router.refresh();
    } catch {
      setError("Couldn’t disconnect the mailbox. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel divide-y divide-white/10">
      <header className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">
            Campaign mailboxes <span className="muted ml-1 text-sm font-normal">{accounts.length}</span>
          </h2>
          <p className="muted mt-1 text-[13px]">
            {demo
              ? "Mailbox changes are disabled in the demo."
              : "Send sequences and receive replies in Unibox."}
          </p>
        </div>
        <button className="btn primary" disabled={demo} onClick={() => setOpen("add")}>
          <Plus size={16} /> Add mailbox
        </button>
      </header>
      {!demo && googleEnabled && mailbox === "connected" && (
        <p role="status" className="px-5 py-3 text-sm text-emerald-300">
          Google mailbox connected.
        </p>
      )}
      {!demo && googleEnabled && (mailbox === "failed" || mailbox === "consent") && (
        <p role="alert" className="px-5 py-3 text-sm text-rose-300">
          {mailbox === "consent"
            ? "Choose a verified Google account and grant mail access to connect it."
            : "Couldn’t connect Google. Check that SMTP and IMAP are enabled and try again."}
        </p>
      )}
      {accounts.length === 0 && (
        <div className="muted flex flex-col items-center gap-3 p-8 text-center text-sm">
          <MailPlus size={24} /> Add your first mailbox to send campaigns.
        </div>
      )}
      {accounts.map((account) => (
        <div className="flex items-center gap-3 px-5 py-4 text-sm" key={account.id}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-400/10 text-violet-300">
            <Mail size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-medium">{account.name || account.email}</h3>
            {account.name && (
              <p className="muted mt-0.5 truncate text-[13px]" title={account.email}>
                {account.email}
              </p>
            )}
            <p className="muted mt-1 text-xs md:hidden">
              {account.provider} · {account.dailyLimit} per day
            </p>
          </div>
          <span className="muted hidden min-w-32 text-[13px] md:block">{account.provider}</span>
          <span className="muted hidden min-w-32 text-[13px] md:block">{account.dailyLimit} per day</span>
          <button
            className="btn icon"
            title="Disconnect mailbox"
            aria-label={"Disconnect " + account.email}
            disabled={demo}
            onClick={() => setOpen(account)}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      {open === "add" && <AddMailbox googleEnabled={googleEnabled} close={close} />}
      {open && open !== "add" && (
        <Modal title="Disconnect mailbox?" onClose={() => !pending && close()}>
          <p className="text-sm leading-relaxed text-zinc-300 [overflow-wrap:anywhere]">
            Disconnecting <strong>{open.email}</strong> clears its credentials and keeps your email history.
            Assigned follow-ups will wait until you reconnect. Mail already in progress may still go out.
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-300">
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button className="btn" disabled={pending} onClick={close}>
              Cancel
            </button>
            <button className="btn danger" disabled={pending} onClick={() => remove(open)}>
              Disconnect mailbox
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function AddMailbox({ googleEnabled, close }: { googleEnabled: boolean; close: () => void }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [manualProvider, setManualProvider] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const domain = email.trim().toLowerCase().split("@")[1];
  const provider =
    manualProvider || Object.entries(PROVIDERS).find(([, p]) => p.domains.includes(domain))?.[0] || "SMTP";
  const preset = PROVIDERS[provider as keyof typeof PROVIDERS];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await addEmailAccount(form);
      if ("error" in result && typeof result.error === "string") {
        setError(result.error);
        return;
      }
      close();
      router.refresh();
    } catch {
      setError("Couldn’t save this mailbox. Check your account details and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add mailbox" onClose={() => !busy && close()} className="!max-w-2xl">
      <form onSubmit={submit} className="space-y-5 text-[13px] [&_.field]:mt-1.5 [&_.field]:w-full">
        {googleEnabled && (
          <button
            type="button"
            disabled={busy}
            className="btn w-full"
            onClick={async () => {
              setError("");
              setBusy(true);
              try {
                await signIn("google", { callbackUrl: "/settings" });
              } catch {
                setError("Couldn’t open Google sign-in. Try again.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Mail size={16} /> Connect or reconnect with Google
          </button>
        )}
        <p className="muted">We’ll check SMTP and IMAP without sending mail or marking messages as read.</p>
        <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label>
            Display name
            <input name="name" placeholder="Alex Morgan" className="field" required />
          </label>
          <label>
            Email address
            <input
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="alex@example.com"
              className="field"
              required
            />
          </label>
          <label className="sm:col-span-2">
            Provider
            <select
              className="field"
              name="provider"
              value={provider}
              onChange={(event) => setManualProvider(event.target.value)}
            >
              <option value="SMTP">Custom SMTP and IMAP</option>
              {Object.entries(PROVIDERS).map(([key, p]) => (
                <option key={key} value={key}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {(["smtp", "imap"] as const).map((protocol) => (
            <div key={protocol} className="space-y-3 border-t border-white/10 pt-4">
              <h3 className="flex items-center gap-2 font-semibold">
                {protocol === "smtp" ? (
                  <>
                    <Send size={15} /> Outgoing · SMTP
                  </>
                ) : (
                  <>
                    <Inbox size={15} /> Incoming · IMAP
                  </>
                )}
              </h3>
              <div className="grid grid-cols-[minmax(0,1fr)_76px] gap-2" key={provider}>
                <label>
                  Host
                  <input
                    className="field"
                    required
                    name={protocol + "Host"}
                    defaultValue={preset?.[protocol]}
                    placeholder={protocol + ".example.com"}
                  />
                </label>
                <label>
                  Port
                  <input
                    className="field"
                    required
                    name={protocol + "Port"}
                    type="number"
                    min={1}
                    max={65535}
                    defaultValue={protocol === "smtp" ? 587 : 993}
                  />
                </label>
              </div>
              <label className="block">
                Username
                <input
                  className="field"
                  required
                  name={protocol + "User"}
                  defaultValue={email}
                  placeholder="alex@example.com"
                  key={email}
                />
              </label>
              <label className="block">
                App password
                <input
                  className="field"
                  required
                  type="password"
                  name={protocol + "Pass"}
                  autoComplete="new-password"
                />
              </label>
            </div>
          ))}
        </fieldset>
        {error && (
          <p role="alert" className="flex gap-2 text-rose-300">
            <AlertTriangle size={16} /> {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Connecting…" : "Save mailbox"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
