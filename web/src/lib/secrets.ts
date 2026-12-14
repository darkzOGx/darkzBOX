import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";

export const protectedFields: Record<string, readonly string[]> = {
  EmailAccount: ["smtpPass", "imapPass", "accessToken", "refreshToken", "idToken"],
  SenderConfig: ["smtpPass"],
  ReplyGuyConfig: ["anthropicApiKey"],
};
export const envelope = "darkzbox:v1:";

export function dataKey() {
  const value = process.env.DATA_ENCRYPTION_KEY ?? "";
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value)
    throw new Error("Set DATA_ENCRYPTION_KEY to 32 random bytes encoded as base64.");
  return key;
}

export function encryptField(context: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return envelope + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decryptField(context: string, value: string) {
  if (!value.startsWith(envelope))
    throw new Error("Legacy credentials found. Run npm run db:setup before starting the app.");
  const bytes = Buffer.from(value.slice(envelope.length), "base64");
  const decipher = createDecipheriv("aes-256-gcm", dataKey(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

// Only traverse Prisma relations, never arbitrary JSON such as lead variables.
type Row = Record<string, unknown>;
const relations: Record<string, string> = {
  emailAccounts: "EmailAccount",
  emailAccount: "EmailAccount",
  assignedAccount: "EmailAccount",
  replyGuyConfig: "ReplyGuyConfig",
  workspace: "Workspace",
  campaign: "Campaign",
  leads: "Lead",
  lead: "Lead",
  logs: "EmailLog",
  campaigns: "Campaign",
};

function transform(input: unknown, model: string, writing: boolean): unknown {
  if (Array.isArray(input)) return input.map((row) => transform(row, model, writing));
  if (!input || typeof input !== "object") return input;
  const row = input as Row;
  for (const field of protectedFields[model] ?? []) {
    const update = row[field];
    const container = writing && update && typeof update === "object" ? (update as Row) : row;
    const property = container === row ? field : "set";
    const value = container[property];
    if (typeof value === "string" && value.length) {
      container[property] = (writing ? encryptField : decryptField)(model + "." + field, value);
    }
  }
  for (const field of Object.keys(row)) {
    if (!Object.hasOwn(relations, field) || !row[field]) continue;
    const next = relations[field];
    if (!writing) transform(row[field], next, false);
    else if (typeof row[field] === "object") {
      // Keep writes to secret-bearing records explicit and auditable.
      const operation = row[field] as Row;
      for (const name of ["create", "update", "upsert", "connectOrCreate", "createMany", "updateMany"]) {
        if (operation[name] && protectedFields[next]) throw new Error("Use a direct credential write.");
      }
    }
  }
  return row;
}

export const credentialMiddleware: Prisma.Middleware = async (params, next) => {
  if (!params.model) return next(params);
  const { model, args } = params;
  for (const key of ["data", "create", "update"]) {
    if (args?.[key]) transform(args[key], model, true);
  }
  const result = await next(params);
  transform(result, model, false);
  return result;
};
