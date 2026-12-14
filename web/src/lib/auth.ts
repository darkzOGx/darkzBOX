import type { Account, NextAuthOptions, User } from "next-auth";
import { Prisma } from "@prisma/client";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { demo } from "@/lib/demo";
import type { verifyMailbox } from "./email-engine";

const google =
  !demo &&
  process.env.GOOGLE_CLIENT_ID &&
  process.env.GOOGLE_CLIENT_SECRET &&
  !process.env.GOOGLE_CLIENT_ID.startsWith("INSERT_");
const mailScope = "https://mail.google.com/";

export async function connectGoogleMailbox(user: User, account: Account, verify: typeof verifyMailbox) {
  const email = user.email?.trim().toLowerCase();
  if (
    !email ||
    !account.access_token ||
    !account.expires_at ||
    account.expires_at <= Date.now() / 1000 ||
    !account.scope?.split(/\s+/).includes(mailScope)
  )
    return "/settings?mailbox=consent";

  const workspace = await prisma.workspace.findFirstOrThrow();
  const existing = await prisma.emailAccount.findFirst({
    where: { workspaceId: workspace.id, email: { equals: email, mode: "insensitive" } },
  });
  const refreshToken = account.refresh_token || existing?.refreshToken;
  if (!refreshToken) return "/settings?mailbox=consent";

  // Re-link in place. Replace both custom endpoints and old passwords together
  // so no OAuth credentials can be used with the previous mail servers.
  const mailbox = {
    provider: "GMAIL",
    disconnectedAt: null,
    email,
    smtpHost: "smtp.gmail.com",
    smtpPort: 587,
    smtpUser: email,
    smtpPass: "",
    imapHost: "imap.gmail.com",
    imapPort: 993,
    imapUser: email,
    imapPass: null,
    accessToken: account.access_token,
    refreshToken,
    expiresAt: account.expires_at,
    tokenType: account.token_type,
    idToken: null,
  };
  await verify(mailbox);
  if (existing) {
    await prisma.emailAccount.update({
      where: { id: existing.id },
      data: { ...mailbox, ...(!existing.refreshToken && { imapCursor: Prisma.DbNull }) },
    });
  } else {
    await prisma.emailAccount.create({ data: { ...mailbox, workspaceId: workspace.id, name: user.name } });
  }
  return "/settings?mailbox=connected";
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
        if (
          demo ||
          !ADMIN_USERNAME ||
          !ADMIN_PASSWORD ||
          credentials?.username !== ADMIN_USERNAME ||
          credentials.password !== ADMIN_PASSWORD
        )
          return null;
        return { id: "admin", name: ADMIN_USERNAME, email: process.env.ADMIN_EMAIL || null };
      },
    }),
    ...(google
      ? [
          GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            authorization: {
              params: {
                scope: "openid email profile " + mailScope,
                access_type: "offline",
                prompt: "consent",
              },
            },
          }),
        ]
      : []),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.id = user.id;
      return token;
    },
    async session({ session, token }) {
      if (session.user) session.user.id = token.id as string;
      return session;
    },
    async signIn({ user, account, profile }) {
      if (account?.provider === "credentials") return true;
      if (!google || account?.provider !== "google") return false;
      if (!profile || !("email_verified" in profile) || profile.email_verified !== true)
        return "/settings?mailbox=consent";

      // The route requires an existing admin session. Always return a redirect
      // to stop NextAuth before it can issue a new session for the mailbox.
      try {
        const { verifyMailbox } = await import("./email-engine");
        return await connectGoogleMailbox(user, account, verifyMailbox);
      } catch {
        return "/settings?mailbox=failed";
      }
    },
  },
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt" },
};
