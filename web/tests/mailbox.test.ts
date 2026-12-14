import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Account } from "next-auth";
import { simpleParser } from "mailparser";
import { testDatabase } from "./helpers/database";
import { localMailbox } from "./helpers/mailbox";

let database: Awaited<ReturnType<typeof testDatabase>>;
let prisma: typeof import("../src/lib/prisma").prisma;

before(async () => {
  database = await testDatabase();
  process.env.GOOGLE_CLIENT_ID = "fixture-client";
  process.env.GOOGLE_CLIENT_SECRET = "fixture-secret";
  process.env.NEXTAUTH_SECRET = "fixture-only-in-memory-session-secret";
  ({ prisma } = await import("../src/lib/prisma"));
  await prisma.workspace.create({ data: { id: "workspace", name: "Test" } });
});
after(async () => {
  await prisma?.$disconnect();
  await database?.close();
});

test("Mailbox checks verify both protocols without sending, and release failed connections", async () => {
  const fixture = await localMailbox();
  try {
    const { verifyMailbox } = await import("../src/lib/email-engine");
    await verifyMailbox(fixture.account);
    assert.deepEqual(fixture.delivered, []);
    assert.ok(fixture.commands.some((verb) => verb.startsWith("EXAMINE ")));
    assert.ok(fixture.commands.includes("LOGOUT"));
    await verifyMailbox({ ...fixture.account, smtpPass: "", imapPass: null, accessToken: "fixture-access" });
    assert.equal(fixture.state.oauthSmtp, true);
    assert.ok(fixture.commands.includes("AUTHENTICATE"));
    fixture.state.refuseImap = true;
    await assert.rejects(verifyMailbox(fixture.account), /IMAP verification failed/);
    await assert.rejects(
      verifyMailbox({ ...fixture.account, smtpPass: "invalid" }),
      /SMTP verification failed/,
    );
    assert.deepEqual(fixture.delivered, []);
  } finally {
    await fixture.close();
  }
});

test("SMTP and IMAP preserve threading, skip ambiguous contacts, import full MIME and replay safely", async () => {
  const fixture = await localMailbox();
  try {
    const { sendEmailViaAccount } = await import("../src/lib/email-engine");
    const { syncUnibox } = await import("../src/worker/imap-listener");
    const account = await prisma.emailAccount.create({
      data: { ...fixture.account, workspaceId: "workspace", id: "mailbox" },
    });
    for (const id of ["original", "other", "suppressed", "uncontacted"]) {
      await prisma.campaign.create({ data: { id, name: id, workspaceId: "workspace" } });
      await prisma.lead.create({
        data: {
          id,
          campaignId: id,
          assignedAccountId: account.id,
          status: id === "suppressed" ? "UNSUBSCRIBED" : id === "uncontacted" ? "PENDING" : "CONTACTED",
          email: ["original", "other"].includes(id) ? "lead@example.org" : id + "@example.org",
        },
      });
      if (id === "uncontacted") continue;
      await prisma.emailLog.create({
        data: {
          type: "SENT",
          emailAccountId: account.id,
          leadId: id,
          campaignId: id,
          messageId: "<" + id + "@example.org>",
          sentAt: new Date(Date.now() - 30_000),
        },
      });
    }

    const outbound = await sendEmailViaAccount(account, {
      to: "lead@example.org",
      subject: "Re: Subject",
      automated: true,
      inReplyTo: "<original@example.org>",
      messageId: "<sent@example.org>",
      html: "<p>Test</p>",
    });
    assert.equal(outbound, "<sent@example.org>");
    assert.equal(fixture.delivered.length, 1);
    const parsed = await simpleParser(fixture.delivered[0]);
    assert.equal(parsed.headers.get("auto-submitted"), "auto-replied");
    assert.equal(parsed.inReplyTo, "<original@example.org>");
    await prisma.emailLog.create({
      data: {
        type: "PENDING",
        emailAccountId: account.id,
        leadId: "original",
        campaignId: "original",
        messageId: outbound,
      },
    });
    fixture.sent.push(fixture.delivered[0], fixture.delivered[0].replace(outbound, "<manual@example.org>"));

    function received(id: string, address = "lead", reference = "original") {
      return [
        "From: Contact <" + address + "@example.org>",
        "To: admin@example.org",
        "Subject: =?UTF-8?Q?R=C3=A9ponse?=",
        ...(id ? ["Message-ID: <" + id + "@example.org>"] : []),
        ...(reference ? ["References: <" + reference + "@example.org>"] : []),
        "MIME-Version: 1.0",
        "Content-Type: multipart/mixed; boundary=divider",
        "",
        "--divider",
        "Content-Type: text/plain; charset=utf-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        "Thank you. ".repeat(55) + "caf=C3=A9",
        "--divider",
        "Content-Type: application/octet-stream",
        "Content-Disposition: attachment; filename=attachment",
        "",
        "discard",
        "--divider--",
        "",
      ].join("\r\n");
    }
    for (let i = 0; i < 51; i++) fixture.inbox.push(received("noise" + i, "noise"));
    fixture.inbox.push(
      received("ambiguous", "lead", ""),
      received("unrelated-thread", "suppressed", "unknown-message"),
      received("pending", "uncontacted"),
      received("first"),
      received("first"),
      received("stop", "suppressed", "suppressed"),
    );
    await syncUnibox();
    const logs = await prisma.emailLog.findMany({ where: { type: "REPLIED" } });
    assert.equal(logs.length, 2);
    const reply = logs.find((log) => log.leadId === "original")!;
    assert.equal(reply.threadId, "<original@example.org>");
    assert.equal(reply.subject, "Réponse");
    assert.equal(reply.bodySnippet?.trim(), "Thank you. ".repeat(55) + "café");
    assert.equal(await prisma.emailLog.count({ where: { type: "MANUAL_SENT" } }), 1);
    assert.equal((await prisma.lead.findUniqueOrThrow({ where: { id: "original" } })).status, "REPLIED");
    assert.equal(
      (await prisma.lead.findUniqueOrThrow({ where: { id: "suppressed" } })).status,
      "UNSUBSCRIBED",
    );
    assert.equal((await prisma.lead.findUniqueOrThrow({ where: { id: "other" } })).status, "CONTACTED");
    assert.ok(fixture.commands.every((line) => !/STORE|SELECT|UNSEEN|\\Seen/i.test(line)));
    const fetchCount = () => fixture.commands.filter((line) => line.includes("BODY.PEEK[]")).length;
    assert.equal(fetchCount(), 5, "Only matching addresses should download bodies");
    await syncUnibox();
    assert.equal(fetchCount(), 5, "No rescanning after checkpoint");

    fixture.inbox.push(received("again"), received("retry"));
    fixture.state.failUid = fixture.inbox.length;
    fixture.inbox.push(received("after-failure"));
    await assert.rejects(syncUnibox(), /mailbox sync/);
    assert.equal(await prisma.emailLog.count({ where: { type: "REPLIED" } }), 4);
    fixture.state.failUid = 0;
    await Promise.all([syncUnibox(), syncUnibox()]);
    fixture.state.validity++;
    await syncUnibox();
    assert.equal(await prisma.emailLog.count({ where: { type: "REPLIED" } }), 5);
    fixture.inbox.push(received(""));
    await syncUnibox();
    assert.equal(await prisma.emailLog.count({ where: { type: "REPLIED", messageId: null } }), 1);

    function command(id: string, text: string) {
      return received(id).replace("Thank you. ".repeat(55) + "caf=C3=A9", text);
    }
    fixture.inbox.push(
      "Auto-Submitted: auto-replied\r\n" + command("auto", "Unsubscribe"),
      command("quoted", "Yes please\r\n\r\nOn Friday, Alex wrote:\r\n> unsubscribe"),
    );
    await syncUnibox();
    assert.equal(await prisma.blockedEmail.count(), 0);
    fixture.inbox.push(
      "X-Auto-Response-Suppress: All\r\n" +
        command("explicit", "Please remove me from your mailing list. Thanks!"),
    );
    await syncUnibox();
    assert.equal(await prisma.blockedEmail.count({ where: { email: "lead@example.org" } }), 1);
    assert.equal(
      await prisma.lead.count({ where: { email: "lead@example.org", status: "UNSUBSCRIBED" } }),
      2,
    );
    assert.equal(fixture.delivered.length, 1);
  } finally {
    await fixture.close();
  }
});

test("Opt-outs require a clear command, never boilerplate or a quoted line", async () => {
  const { explicitOptOut } = await import("../src/worker/imap-listener");
  for (const text of [
    "STOP",
    "Unsubscribe me",
    "Remove me please.",
    "Do not contact me again",
    "Please opt out",
  ]) {
    assert.equal(explicitOptOut("", text), true);
  }
  assert.equal(explicitOptOut("Unsubscribe", ""), true);
  for (const text of [
    "Please don't unsubscribe me",
    "Stop by tomorrow",
    "> unsubscribe",
    "Yes\nUnsubscribe",
    "On Monday somebody wrote:\nUnsubscribe",
    "Reply STOP to unsubscribe",
    "Where is the unsubscribe link?",
  ]) {
    assert.equal(explicitOptOut("Re: unsubscribe", text), false);
  }
});

test("Google authorization and callback both require the signed-in administrator", async () => {
  const { NextRequest } = await import("next/server");
  const { GET, POST } = await import("../src/app/api/auth/[...nextauth]/route");
  for (const [action, handler] of [
    ["callback", GET],
    ["signin", POST],
  ] as const) {
    const req = new NextRequest("http://127.0.0.1/api/auth/" + action + "/google");
    const result = await handler(req, { params: Promise.resolve({ nextauth: [action, "google"] }) });
    assert.equal(result.status, 401);
  }
});

test("Google re-link verifies consent and endpoints, preserves history and refreshes once for both protocols", async (t) => {
  const { connectGoogleMailbox, authOptions } = await import("../src/lib/auth");
  const { mailboxAccessToken } = await import("../src/lib/google-mail");
  const user = { id: "google-id", email: "GOOGLE@example.org" };
  t.after(async () => {
    await prisma.emailAccount.deleteMany({ where: { id: "google" } });
  });
  await prisma.emailAccount.create({
    data: {
      workspaceId: "workspace",
      id: "google",
      email: "google@example.org",
      sentToday: 12,
      imapHost: "old.example.org",
      imapPort: 993,
      imapUser: "old",
      imapPass: "old",
      smtpHost: "old.example.org",
      smtpPort: 465,
      smtpUser: "old",
      smtpPass: "old",
    },
  });
  const account: Account = {
    type: "oauth",
    provider: "google",
    providerAccountId: user.id,
    scope: "openid email https://mail.google.com/",
    access_token: "initial",
    refresh_token: "refresh",
    expires_at: Math.ceil(Date.now() / 1000) + 3600,
  };
  const verify = async (mailbox: Parameters<typeof import("../src/lib/email-engine").verifyMailbox>[0]) => {
    assert.equal(mailbox.smtpHost, "smtp.gmail.com");
    assert.equal(mailbox.imapHost, "imap.gmail.com");
    assert.equal(mailbox.smtpPass, "");
    assert.equal(mailbox.imapPass, null);
  };
  assert.equal(
    await authOptions.callbacks!.signIn!({ user, account, profile: {} }),
    "/settings?mailbox=consent",
  );
  assert.equal(
    await connectGoogleMailbox(user, { ...account, scope: "email" }, verify),
    "/settings?mailbox=consent",
  );
  await assert.rejects(
    connectGoogleMailbox(user, account, async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  assert.equal(
    (await prisma.emailAccount.findUniqueOrThrow({ where: { id: "google" } })).smtpHost,
    "old.example.org",
  );
  assert.equal(await connectGoogleMailbox(user, account, verify), "/settings?mailbox=connected");
  await connectGoogleMailbox(user, { ...account, refresh_token: undefined }, verify);
  assert.equal(await prisma.emailAccount.count({ where: { email: "google@example.org" } }), 1);
  const linked = await prisma.emailAccount.findUniqueOrThrow({ where: { id: "google" } });
  assert.equal(linked.sentToday, 12);
  assert.equal(linked.refreshToken, "refresh");
  assert.equal(await mailboxAccessToken(linked), "initial");
  const expired = await prisma.emailAccount.update({ where: { id: linked.id }, data: { expiresAt: 1 } });
  const fetchToken = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(options.method, "POST");
    assert.equal((options.body as URLSearchParams).get("refresh_token"), "refresh");
    return Response.json({ access_token: "renewed", refresh_token: "rotated", expires_in: 3600 });
  });
  assert.deepEqual(await Promise.all([mailboxAccessToken(expired), mailboxAccessToken(expired)]), [
    "renewed",
    "renewed",
  ]);
  assert.equal(fetchToken.mock.callCount(), 1);
  const updated = await prisma.emailAccount.findUniqueOrThrow({ where: { id: linked.id } });
  assert.equal(updated.refreshToken, "rotated");
  assert.equal(updated.accessToken, "renewed");
  assert.ok(updated.expiresAt! > Date.now() / 1000);
  const { rows } = await database.db.query<{ accessToken: string }>(
    'SELECT "accessToken" FROM "EmailAccount" WHERE id = $1',
    ["google"],
  );
  assert.ok(rows[0].accessToken.startsWith("darkzbox:v1:"));
  await assert.rejects(mailboxAccessToken({ ...updated, imapHost: "imap.example.org" }), /Reconnect/);
  fetchToken.mock.mockImplementation(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
  const invalid = await prisma.emailAccount.update({ where: { id: "google" }, data: { expiresAt: 1 } });
  await assert.rejects(mailboxAccessToken(invalid), /Reconnect/);
  assert.equal(
    (await prisma.emailAccount.findUniqueOrThrow({ where: { id: "google" } })).refreshToken,
    "rotated",
  );
});
