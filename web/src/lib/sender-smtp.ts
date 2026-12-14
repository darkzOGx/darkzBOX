import { isIP } from "node:net";
import nodemailer from "nodemailer";

type Connection = {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass?: string;
  accessToken?: string | null;
  useTls?: boolean;
};

export function validateSmtpConnection({
  smtpHost,
  smtpPort,
  smtpUser,
  smtpPass,
  accessToken,
  useTls,
}: Connection) {
  const loopback = smtpHost === "127.0.0.1" || smtpHost === "::1";
  if (
    typeof smtpHost !== "string" ||
    (!isIP(smtpHost) && !/^[a-z0-9][a-z0-9.-]*$/i.test(smtpHost)) ||
    !Number.isInteger(smtpPort) ||
    smtpPort < 1 ||
    smtpPort > 65535 ||
    !smtpUser.trim() ||
    /[\r\n]/.test(smtpUser) ||
    (!accessToken && !smtpPass) ||
    (useTls === false && smtpPort !== 465 && !loopback)
  ) {
    throw new Error("Check the SMTP settings. Remote connections require TLS.");
  }
  return { secure: smtpPort === 465, requireTLS: smtpPort !== 465 && (useTls ?? !loopback) };
}

export function createSmtpTransport(connection: Connection) {
  const { secure, requireTLS } = validateSmtpConnection(connection);
  const { smtpHost, smtpPort, smtpUser, smtpPass, accessToken } = connection;
  const options = {
    host: smtpHost,
    port: smtpPort,
    secure,
    requireTLS,
    ignoreTLS: !secure && !requireTLS,
    forceAuth: true,
    auth: accessToken
      ? { type: "OAuth2" as const, user: smtpUser, accessToken }
      : { user: smtpUser, pass: smtpPass! },
    disableFileAccess: true,
    disableUrlAccess: true,
    dnsTimeout: 10_000,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  };
  return nodemailer.createTransport(options);
}
