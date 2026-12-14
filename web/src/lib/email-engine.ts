import type { EmailAccount } from "@prisma/client";
import { isIP } from "node:net";
import { ImapFlow } from "imapflow";
import { mailboxAccessToken } from "./google-mail";
import { createSmtpTransport } from "./sender-smtp";
import { validEmail } from "../components/lead-csv";

type Mailbox = Pick<
  EmailAccount,
  | "email"
  | "smtpHost"
  | "smtpPort"
  | "smtpUser"
  | "smtpPass"
  | "imapHost"
  | "imapPort"
  | "imapUser"
  | "imapPass"
> & { accessToken?: string | null };

export async function withImap<T>(mailbox: Mailbox, run: (imap: ImapFlow) => Promise<T>) {
  const { imapHost: host, imapPort: port, imapUser: user, imapPass, accessToken } = mailbox;
  if (
    (!isIP(host) && !/^[a-z0-9][a-z0-9.-]*$/i.test(host)) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !user.trim() ||
    /[\r\n]/.test(user) ||
    (!accessToken && !imapPass)
  )
    throw new Error("Check the IMAP settings.");
  const imap = new ImapFlow({
    host,
    port,
    secure: port === 993,
    doSTARTTLS: port !== 993 && host !== "127.0.0.1" && host !== "::1",
    auth: accessToken ? { user, accessToken } : { user, pass: imapPass! },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  // ImapFlow also emits socket errors outside awaited commands.
  imap.on("error", () => imap.close());
  try {
    await imap.connect();
    return await run(imap);
  } finally {
    if (imap.usable) await imap.logout().catch(() => {});
    imap.close();
  }
}

export async function verifyMailbox(mailbox: Mailbox) {
  const smtp = createSmtpTransport(mailbox);
  try {
    await smtp.verify();
  } catch {
    throw new Error("SMTP verification failed. Check the outgoing server and credentials.");
  } finally {
    smtp.close();
  }
  try {
    await withImap(mailbox, (client) => client.mailboxOpen("INBOX", { readOnly: true }));
  } catch {
    throw new Error("IMAP verification failed. Check incoming settings and enable inbox access.");
  }
}

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  messageId?: string;
  automated?: boolean;
  inReplyTo?: string;
  references?: string;
}

export async function sendEmailViaAccount(account: EmailAccount, email: EmailOptions): Promise<string> {
  if (!validEmail(email.to) || !validEmail(account.email)) throw new Error("Invalid email address.");
  const accessToken = await mailboxAccessToken(account);
  const smtp = createSmtpTransport({ ...account, accessToken });
  try {
    const result = await smtp.sendMail({
      from: { name: account.name || account.email, address: account.email },
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      messageId: email.messageId,
      headers: email.automated ? { "Auto-Submitted": "auto-replied" } : undefined,
      inReplyTo: email.inReplyTo,
      references: email.references || email.inReplyTo,
    });
    return result.messageId;
  } finally {
    smtp.close();
  }
}
