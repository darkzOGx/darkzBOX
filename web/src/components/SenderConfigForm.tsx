"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Cable, Save, Server } from "lucide-react";
import { saveSenderConfig, testSenderConfig } from "@/actions/sender";
import { useWorkspace } from "@/components/LayoutWrapper";

interface Config {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hasPassword: boolean;
  fromName: string | null;
  fromEmail: string;
  useTls: boolean;
  dailyLimit: number;
  delayBetween: number;
}

export function SenderConfigForm({ initial }: { initial: Config | null }) {
  const { demo } = useWorkspace();
  const router = useRouter();
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || demo) return;
    const test = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "test";
    const data = new FormData(event.currentTarget);
    const config = {
      smtpHost: String(data.get("smtpHost")).trim(),
      smtpPort: Number(data.get("smtpPort")),
      smtpUser: String(data.get("smtpUser")).trim(),
      smtpPass: password,
      fromName: String(data.get("fromName")).trim(),
      fromEmail: String(data.get("fromEmail")).trim(),
      useTls: data.has("useTls"),
      dailyLimit: Number(data.get("dailyLimit")),
      delayBetween: Number(data.get("delayBetween")),
    };
    if (
      !password &&
      (!initial?.hasPassword ||
        initial.smtpHost !== config.smtpHost ||
        initial.smtpPort !== config.smtpPort ||
        initial.smtpUser !== config.smtpUser ||
        initial.useTls !== config.useTls)
    ) {
      setResult({
        success: false,
        message: "Enter the password for these SMTP settings.",
      });
      return;
    }
    if (!config.useTls && config.smtpPort !== 465 && !["127.0.0.1", "::1"].includes(config.smtpHost)) {
      setResult({ success: false, message: "Turn on TLS for a remote SMTP server." });
      return;
    }
    setBusy(test ? "test" : "save");
    setResult(null);
    try {
      if (test) {
        const result = await testSenderConfig(config);
        if (!result.success) throw new Error();
        setResult({ success: true, message: "SMTP connection verified. Save to apply your changes." });
      } else {
        await saveSenderConfig(config);
        setPassword("");
        setResult({ success: true, message: "Sender settings saved." });
        router.refresh();
      }
    } catch {
      setResult({
        success: false,
        message: test
          ? "Connection failed. Check your host, port and credentials."
          : "Couldn’t save these settings. Try again.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="sender" className="panel scroll-mt-24">
      <header className="flex items-center gap-3 border-b border-white/10 p-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-400/10 text-violet-300">
          <Server size={18} />
        </span>
        <div>
          <h2 className="font-semibold">Sender SMTP</h2>
          <p className="muted mt-1 text-[13px]">
            One-time sends use a separate SMTP account.{demo && " Configuration is read-only in the demo."}
          </p>
        </div>
      </header>
      <form onSubmit={submit} onChange={() => setResult(null)}>
        <fieldset
          disabled={demo || !!busy}
          className="grid min-w-0 gap-4 p-5 text-[13px] sm:grid-cols-2 xl:grid-cols-3 [&_.field]:mt-1.5 [&_.field]:w-full [&_.field:disabled]:!opacity-80"
        >
          <label>
            From name
            <input
              name="fromName"
              defaultValue={initial?.fromName ?? ""}
              className="field"
              placeholder="Alex Morgan"
            />
          </label>
          <label>
            From email
            <input
              name="fromEmail"
              type="email"
              defaultValue={initial?.fromEmail}
              className="field"
              placeholder="alex@example.com"
              required
            />
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_80px] gap-2">
            <label>
              SMTP host
              <input
                name="smtpHost"
                defaultValue={initial?.smtpHost}
                className="field"
                placeholder="smtp.example.com"
                required
              />
            </label>
            <label>
              Port
              <input
                name="smtpPort"
                type="number"
                min={1}
                max={65535}
                defaultValue={initial?.smtpPort ?? 587}
                className="field"
                required
              />
            </label>
          </div>
          <label>
            SMTP username
            <input
              name="smtpUser"
              defaultValue={initial?.smtpUser}
              className="field"
              placeholder="alex@example.com"
              required
            />
          </label>
          <label>
            SMTP password
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required={!initial?.hasPassword}
              placeholder={initial?.hasPassword ? "Saved · enter a replacement" : "App password"}
              className="field"
            />
          </label>
          <label className="flex items-center gap-2 xl:pt-6">
            <input
              type="checkbox"
              className="h-4 w-4"
              name="useTls"
              defaultChecked={initial?.useTls ?? true}
            />{" "}
            Use TLS (required for remote SMTP)
          </label>
          <label>
            Delay between attempts (seconds)
            <input
              name="delayBetween"
              type="number"
              min={0}
              defaultValue={initial?.delayBetween ?? 5}
              className="field"
              required
            />
          </label>
          <label>
            Daily limit
            <input
              name="dailyLimit"
              type="number"
              min={1}
              defaultValue={initial?.dailyLimit ?? 500}
              className="field"
              required
            />
          </label>
          <p className="muted self-center text-xs leading-relaxed sm:col-span-2 xl:col-span-1 xl:pt-6">
            All Sender campaigns share this limit. Each SMTP attempt counts, including failures. The limit
            resets at midnight UTC.
          </p>
        </fieldset>
        {!demo && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 p-5">
            {result && (
              <p
                role="status"
                className={"mr-auto text-sm " + (result.success ? "text-emerald-300" : "text-rose-300")}
              >
                {result.message}
              </p>
            )}
            <button type="submit" className="btn" value="test" disabled={!!busy}>
              <Cable size={16} /> {busy === "test" ? "Testing…" : "Test connection"}
            </button>
            <button type="submit" className="btn primary" value="save" disabled={!!busy}>
              <Save size={16} /> {busy === "save" ? "Saving…" : "Save changes"}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
