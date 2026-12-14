import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Prisma, type EmailAccount } from "@prisma/client";
import type { FetchMessageObject, ImapFlow } from "imapflow";
import { MailParser, simpleParser, type ParsedMail } from "mailparser";
import { withImap } from "../lib/email-engine";
import { mailboxAccessToken } from "../lib/google-mail";
import { prisma } from "../lib/prisma";
import { isAutomatedSender, processIncomingEmailReply } from "../lib/reply-guy";

type Folder = "inbox" | "sent";
type Cursor = { path: string; validity: string; uid: number };
type Cursors = Partial<Record<Folder, Cursor>>;
type Contact = { id: string; campaignId: string; firstSent: Date; email: string };

function normalize(address: string) {
  const email = address.trim().toLowerCase();
  const [local, domain] = email.split("@");
  if (domain === "gmail.com" || domain === "googlemail.com") return local.replaceAll(".", "") + "@gmail.com";
  return email;
}

// Import only conversations darkzBOX started from this mailbox. Merely being
// on an uncontacted list is not evidence that personal mail is a campaign reply.
async function contactsFor(account: EmailAccount) {
  const sent = { emailAccountId: account.id, type: "SENT" };
  const leads = await prisma.lead.findMany({
    where: { campaign: { workspaceId: account.workspaceId }, logs: { some: sent } },
    select: {
      id: true,
      email: true,
      campaignId: true,
      logs: { where: sent, orderBy: { sentAt: "asc" }, take: 1, select: { sentAt: true } },
    },
  });
  const contacts = new Map<string, Contact[]>();
  for (const lead of leads) {
    if (!lead.logs.length) continue;
    const address = normalize(lead.email);
    const values = contacts.get(address) ?? [];
    values.push({
      id: lead.id,
      email: lead.email,
      campaignId: lead.campaignId,
      firstSent: lead.logs[0].sentAt,
    });
    contacts.set(address, values);
  }
  return contacts;
}

async function identifyThread(accountId: string, contacts: Contact[], parsed: ParsedMail) {
  const references = [parsed.inReplyTo, ...[parsed.references ?? []].flat().reverse()].filter(
    (id): id is string => !!id,
  );
  if (references.length) {
    const parents = await prisma.emailLog.findMany({
      where: {
        emailAccountId: accountId,
        type: { in: ["SENT", "REPLIED", "MANUAL_SENT", "AI_REPLY"] },
        messageId: { in: references },
      },
      select: { leadId: true, threadId: true, messageId: true },
    });
    for (const id of references) {
      const parent = parents.find((log) => log.messageId === id);
      if (!parent) continue;
      const contact = contacts.find((lead) => lead.id === parent.leadId);
      if (!contact) return;
      return { contact, threadId: parent.threadId || id };
    }
    // A reference to a thread unknown to this mailbox is stronger evidence
    // than a coincidental address match. Keep it out of the campaign.
    return;
  }
  // A shared address alone cannot distinguish two campaigns.
  if (contacts.length === 1) return { contact: contacts[0], threadId: undefined };
}

async function messageText(imap: ImapFlow, uid: number) {
  const { content } = await imap.download(String(uid), undefined, { uid: true });
  if (!content) throw new Error("IMAP message unavailable.");
  const parser = new MailParser({ skipTextToHtml: true, skipImageLinks: true });
  let text = "";
  parser.on("data", (part) => {
    if (part.type === "attachment") {
      part.content.once("error", (error: Error) => parser.destroy(error));
      part.content.once("end", () => part.release?.()).resume();
    } else {
      text = part.text || "";
    }
  });
  await pipeline(content, parser);
  return text.replaceAll("\0", "");
}

// Only a standalone command at the start of a reply counts. Never search the
// quoted history, signature, or footer for unsubscribe links and instructions.
export function explicitOptOut(subject: string, body: string) {
  return [subject, body.trimStart().split(/\r?\n/, 1)[0]].some((line) => {
    if (line.length > 128) return false;
    const command = line
      .trim()
      .toLowerCase()
      .replace(/^please[ ,]+/, "")
      .replace(/[.! ]+$/, "")
      .replace(/[ ,.!]+(?:please|thanks|thank you)$/, "");
    return (
      /^(unsubscribe( me)?|opt[ -]?out|stop|remove me)$/.test(command) ||
      /^(remove me from|take me off) (your|the|this) (mailing |email )?list$/.test(command) ||
      /^stop (emailing|contacting) me$/.test(command) ||
      /^(do not|don['’]t) (email|contact) me( again| anymore)?$/.test(command)
    );
  });
}

async function optOut(tx: Prisma.TransactionClient, workspaceId: string, addresses: string[]) {
  await tx.blockedEmail.createMany({
    data: addresses.map((email) => ({ email, workspaceId, reason: "UNSUBSCRIBED" })),
    skipDuplicates: true,
  });
  await tx.lead.updateMany({
    where: {
      campaign: { workspaceId },
      email: { in: addresses, mode: "insensitive" },
      status: { not: "BOUNCED" },
    },
    data: { status: "UNSUBSCRIBED", nextScheduledAt: null },
  });
}

async function importMessage(
  imap: ImapFlow,
  account: EmailAccount,
  folder: Folder,
  cursor: Cursor,
  row: FetchMessageObject,
  contacts: Map<string, Contact[]>,
  backfill: boolean,
) {
  if (!row.headers) throw new Error("IMAP headers unavailable.");
  const parsed = await simpleParser(row.headers);
  const incoming = folder === "inbox";
  const from = parsed.from?.value ?? [];
  const to = [parsed.to ?? []].flat().flatMap((entry) => entry.value);
  if (from.length !== 1 || !from[0].address) return;
  const senderEmail = from[0].address.trim().toLowerCase();
  const ownAddress = normalize(account.email);
  const fromSelf = normalize(senderEmail) === ownAddress;
  if (incoming ? fromSelf : !fromSelf) return;
  if (!incoming && (to.length !== 1 || !to[0].address)) return;
  const target = normalize(incoming ? senderEmail : to[0].address!);
  const sentAt = row.internalDate ? new Date(row.internalDate) : (parsed.date ?? new Date());
  // IMAP INTERNALDATE is only precise to a second.
  const options = contacts
    .get(target)
    ?.filter(
      (contact) => Math.floor(contact.firstSent.getTime() / 1000) <= Math.floor(sentAt.getTime() / 1000),
    );
  if (!options?.length) return;

  const messageId = parsed.messageId?.match(/^<[^<>\s]+@[^<>\s]+>$/)?.[0] ?? null;
  const importKey = createHash("sha256")
    .update(JSON.stringify([account.id, messageId || [cursor.path, cursor.validity, row.uid]]))
    .digest("hex");
  const existing = await prisma.emailLog.findFirst({
    where: { emailAccountId: account.id, OR: [{ importKey }, ...(messageId ? [{ messageId }] : [])] },
    select: { id: true, type: true, importKey: true, sentAt: true },
  });
  // Outlook can request no auto-response on human-written mail. Honor that
  // for automation, while still accepting an explicit opt-out from the sender.
  const headers = new Map(parsed.headers);
  headers.delete("x-auto-response-suppress");
  const human = incoming && !isAutomatedSender(senderEmail, headers);
  const replyCandidate = (log: { id: string; sentAt: Date }) => {
    if (!human || !messageId || (backfill && log.sentAt.getTime() < Date.now() - 120_000)) return;
    return { incomingLogId: log.id, senderEmail, headers: parsed.headers };
  };
  if (existing) {
    // A crash or Redis outage can interrupt a pass after the DB commit.
    // Replay only this import's own job. The queue uses a stable log-based ID.
    if (existing.type === "REPLIED" && existing.importKey === importKey) return replyCandidate(existing);
    return;
  }

  const match = await identifyThread(account.id, options, parsed);
  if (!match && !human) return;
  const bodySnippet = await messageText(imap, row.uid);
  const unsubscribe = human && explicitOptOut(parsed.subject || "", bodySnippet);
  const addresses = [...new Set([senderEmail, ...options.map((lead) => lead.email.trim().toLowerCase())])];
  if (!match) {
    // The address has requested suppression even if no single campaign can
    // take credit for the reply. Do not invent a thread for it.
    if (unsubscribe) await prisma.$transaction((tx) => optOut(tx, account.workspaceId, addresses));
    return;
  }
  const { contact, threadId } = match;
  const created = await prisma
    .$transaction(async (tx) => {
      const log = await tx.emailLog.create({
        data: {
          leadId: contact.id,
          campaignId: contact.campaignId,
          emailAccountId: account.id,
          type: incoming ? "REPLIED" : "MANUAL_SENT",
          messageId,
          importKey,
          threadId: threadId || row.threadId || messageId,
          subject: parsed.subject?.replaceAll("\0", "") || "No Subject",
          bodySnippet,
          sentAt,
        },
        select: { id: true, sentAt: true },
      });
      if (unsubscribe) {
        await optOut(tx, account.workspaceId, addresses);
      } else if (incoming) {
        await tx.lead.updateMany({
          where: { id: contact.id, status: { notIn: ["UNSUBSCRIBED", "BOUNCED"] } },
          data: { status: "REPLIED", nextScheduledAt: null },
        });
      }
      return log;
    })
    .catch((error) => {
      // Another process can win the unique import key after the lookup above.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return;
      throw error;
    });

  if (created && !unsubscribe) return replyCandidate(created);
}

async function syncAccount(account: EmailAccount) {
  const accessToken = await mailboxAccessToken(account);
  await withImap({ ...account, accessToken }, async (imap) => {
    const cursors = (account.imapCursor ?? {}) as Cursors;
    let contacts: Map<string, Contact[]> | undefined;
    let sentComplete = true;

    async function syncFolder(folder: Folder, path: string) {
      const box = await imap.mailboxOpen(path, { readOnly: true });
      const validity = box.uidValidity.toString();
      const previous = cursors[folder];
      const start = previous?.path === path && previous.validity === validity ? previous.uid + 1 : null;
      // Snapshot UIDNEXT before searching so arrivals during a scan wait for
      // the next pass. IMAP reversed ranges include the last message.
      const end = box.uidNext ? box.uidNext - 1 : null;
      if (start !== null && end !== null && start > end) return;
      const ids = box.exists
        ? await imap.search(
            start === null
              ? { since: new Date(Date.now() - 7 * 86_400_000) }
              : { uid: start + ":" + (end ?? "*") },
            { uid: true },
          )
        : [];
      if (!Array.isArray(ids)) throw new Error("IMAP search failed.");
      const uids = ids.filter((uid) => (end === null || uid <= end) && uid >= (start ?? 1));
      const cursor = {
        path,
        validity,
        uid: end ?? uids.reduce((max, uid) => Math.max(max, uid), (start ?? 1) - 1),
      };
      let incomplete = !sentComplete;
      const replies = new Map<string, Parameters<typeof processIncomingEmailReply>[0]>();
      for (let offset = 0; offset < uids.length; offset += 50) {
        contacts ??= await contactsFor(account);
        if (contacts.size === 0) break;
        const batch = uids.slice(offset, offset + 50);
        const messages = await imap.fetchAll(
          batch,
          { headers: true, internalDate: true, threadId: true },
          { uid: true },
        );
        if (messages.length !== batch.length) incomplete = true;
        for (const row of messages) {
          try {
            const reply = await importMessage(imap, account, folder, cursor, row, contacts, start === null);
            if (reply) replies.set(reply.incomingLogId, reply);
          } catch (error) {
            if (!imap.usable) throw error;
            incomplete = true;
          }
        }
      }
      if (incomplete) throw new Error("Incomplete IMAP response.");
      // Evaluate automation only after persisting later replies and opt-outs.
      for (const reply of replies.values()) await processIncomingEmailReply(reply);

      // Commit only a completed folder. A retry after failure safely skips
      // messages already persisted without altering any flags on the server.
      cursors[folder] = cursor;
      await prisma.emailAccount.update({
        where: { id: account.id },
        data: { imapCursor: cursors },
        select: { id: true },
      });
    }

    // Import manual replies first so they suppress automation on older mail.
    try {
      const sent = (await imap.list()).find((box) => box.specialUse === "\\Sent");
      if (sent) await syncFolder("sent", sent.path);
    } catch (error) {
      if (!imap.usable) throw error;
      sentComplete = false;
    }
    await syncFolder("inbox", "INBOX");
    if (!sentComplete) throw new Error("Sent folder unavailable.");
  });
}

async function syncAccounts() {
  const accounts = await prisma.emailAccount.findMany({ where: { disconnectedAt: null } });
  let failed = 0;
  for (const account of accounts) {
    try {
      await syncAccount(account);
    } catch {
      failed++;
      console.error("[Unibox] Sync failed for mailbox", account.id);
    }
  }
  if (failed) throw new Error(failed + " mailbox sync(s) failed. Check the connections in Settings.");
}

let activeSync: Promise<void> | undefined;

export function syncUnibox() {
  activeSync ??= syncAccounts().finally(() => {
    activeSync = undefined;
  });
  return activeSync;
}
