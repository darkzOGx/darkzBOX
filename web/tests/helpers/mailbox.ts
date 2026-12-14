import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { createInterface } from "node:readline";
import { SMTPServer } from "smtp-server";

// Minimal loopback IMAP mailbox. Only read-only commands and BODY.PEEK are
// supported so tests exercise the real client and catch accidental flag writes.
export async function localMailbox() {
  const inbox: string[] = [];
  const sent: string[] = [];
  const commands: string[] = [];
  const delivered: string[] = [];
  const state = { validity: 1234, failUid: 0, refuseImap: false, oauthSmtp: false };
  const imap = createServer((socket) => {
    socket.setNoDelay(true);
    socket.write("* OK fixture\r\n");
    let folder = inbox;
    createInterface({ input: socket }).on("line", (line) => {
      const [tag, verb, arg, range] = line.split(" ");
      commands.push(["LOGIN", "AUTHENTICATE"].includes(verb) ? verb : line.slice(tag.length + 1));
      let response = "";
      if (verb === "LOGIN" && state.refuseImap) {
        socket.write(tag + " NO invalid\r\n");
        return;
      }
      if (verb === "CAPABILITY") response = "* CAPABILITY IMAP4rev1 AUTH=XOAUTH2 SASL-IR\r\n";
      else if (verb === "AUTHENTICATE") {
        if (
          arg !== "XOAUTH2" ||
          Buffer.from(range, "base64").toString() !== "user=admin\x01auth=Bearer fixture-access\x01\x01"
        ) {
          socket.write(tag + " NO invalid\r\n");
          return;
        }
      } else if (line.endsWith('LIST "" ""')) response = '* LIST (\\Noselect) "/" ""\r\n';
      else if (verb === "LIST" || verb === "LSUB") {
        response = "* " + verb + ' () "/" "INBOX"\r\n* ' + verb + ' (\\Sent) "/" "Sent Items"\r\n';
      } else if (verb === "EXAMINE") {
        folder = line.includes("Sent Items") ? sent : inbox;
        response =
          "* " +
          folder.length +
          " EXISTS\r\n* OK [UIDVALIDITY " +
          state.validity +
          "] active\r\n" +
          "* OK [UIDNEXT " +
          (folder.length + 1) +
          "] predicted\r\n";
      } else if (verb === "UID" && arg === "SEARCH") {
        const start = Number(line.match(/UID (\d+)[: ]?/)?.[1] ?? 1);
        response =
          "* SEARCH " +
          folder
            .map((_, i) => i + 1)
            .filter((uid) => uid >= start)
            .join(" ") +
          "\r\n";
      } else if (verb === "UID" && arg === "FETCH" && line.includes("BODY.PEEK")) {
        const header = line.includes("[HEADER]");
        const ids = range.split(",").flatMap((group) => {
          const [first, last] = group.split(":").map(Number);
          return Array.from({ length: (last ?? first) - first + 1 }, (_, index) => first + index);
        });
        if (!header && ids.includes(state.failUid)) {
          socket.write(tag + " NO failure during download\r\n");
          return;
        }
        for (const uid of ids) {
          const source = folder[uid - 1];
          if (!source) continue;
          const bytes = header ? source.split("\r\n\r\n")[0] + "\r\n\r\n" : source;
          const field = header ? "BODY[HEADER]" : "BODY[]<0>";
          response +=
            "* " +
            uid +
            " FETCH (UID " +
            uid +
            " RFC822.SIZE " +
            Buffer.byteLength(source) +
            " " +
            field +
            " {" +
            Buffer.byteLength(bytes) +
            "}\r\n" +
            bytes +
            ")\r\n";
        }
      } else if (verb === "LOGOUT") {
        socket.end("* BYE\r\n" + tag + " OK logout\r\n");
        return;
      } else if (!["LOGIN", "NOOP"].includes(verb)) {
        socket.write(tag + " BAD unsupported\r\n");
        return;
      }
      socket.write(response + tag + " OK done\r\n");
    });
  });
  imap.listen(0, "127.0.0.1");
  await once(imap, "listening");
  const smtp = new SMTPServer({
    disabledCommands: ["STARTTLS"],
    authMethods: ["PLAIN", "LOGIN", "XOAUTH2"],
    allowInsecureAuth: true,
    onAuth(auth, _session, done) {
      state.oauthSmtp = auth.method === "XOAUTH2" && auth.accessToken === "fixture-access";
      if (!state.oauthSmtp && auth.password !== "fixture") return done(new Error("Invalid fixture password"));
      done(null, { user: "admin" });
    },
    onRcptTo(address, _session, done) {
      if (address.address === "missing@example.org")
        return done(Object.assign(new Error("5.1.1 Mailbox does not exist"), { responseCode: 550 }));
      done();
    },
    onData(stream, _session, done) {
      let data = "";
      stream.on("data", (chunk) => {
        data += chunk;
      });
      stream.on("end", () => {
        delivered.push(data);
        done();
      });
    },
  });
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  const account = {
    email: "admin@example.org",
    imapHost: "127.0.0.1",
    imapUser: "admin",
    imapPass: "fixture",
    imapPort: (imap.address() as AddressInfo).port,
    smtpHost: "127.0.0.1",
    smtpUser: "admin",
    smtpPass: "fixture",
    smtpPort: (smtp.server.address() as AddressInfo).port,
  };
  return {
    account,
    commands,
    inbox,
    sent,
    state,
    delivered,
    close: async () => {
      await new Promise<void>((resolve) => smtp.close(resolve));
      await new Promise<void>((resolve) => imap.close(() => resolve()));
    },
  };
}
