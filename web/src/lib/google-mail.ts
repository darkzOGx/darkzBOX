import type { EmailAccount } from "@prisma/client";
import { prisma } from "./prisma";

const renewing = new Map<string, Promise<string>>();
const reconnect = "Reconnect this mailbox with Google in Settings.";

function current(account: EmailAccount) {
  return account.accessToken && (account.expiresAt ?? 0) > Date.now() / 1000 + 60;
}

// SMTP and IMAP share the same persisted expiry (Unix seconds). Never hand
// Google tokens to hostnames left over from a custom mailbox configuration.
export async function mailboxAccessToken(account: EmailAccount) {
  if (!account.accessToken && !account.refreshToken) return;
  if (
    account.provider !== "GMAIL" ||
    account.smtpHost !== "smtp.gmail.com" ||
    account.imapHost !== "imap.gmail.com" ||
    account.smtpUser !== account.email ||
    account.imapUser !== account.email
  )
    throw new Error(reconnect);
  if (current(account)) return account.accessToken!;

  const pending = renewing.get(account.id);
  if (pending) return pending;
  const renewal = renew(account.id).finally(() => renewing.delete(account.id));
  renewing.set(account.id, renewal);
  return renewal;
}

async function renew(id: string) {
  const account = await prisma.emailAccount.findUniqueOrThrow({ where: { id } });
  if (current(account)) return account.accessToken!;
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !account.refreshToken) throw new Error(reconnect);

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!response.ok) throw new Error(reconnect);
  const token = await response.json();
  if (
    typeof token.access_token !== "string" ||
    !token.access_token ||
    !Number.isSafeInteger(token.expires_in) ||
    token.expires_in <= 60
  )
    throw new Error(reconnect);

  // A concurrent re-link or worker may already have replaced these credentials.
  const saved = await prisma.emailAccount.updateMany({
    where: { id, disconnectedAt: null, expiresAt: account.expiresAt },
    data: {
      accessToken: token.access_token,
      expiresAt: Math.floor(Date.now() / 1000) + token.expires_in,
      ...(typeof token.refresh_token === "string" &&
        token.refresh_token && { refreshToken: token.refresh_token }),
    },
  });
  if (saved.count) return token.access_token as string;
  const latest = await prisma.emailAccount.findUniqueOrThrow({ where: { id } });
  if (!current(latest)) throw new Error(reconnect);
  return latest.accessToken!;
}
