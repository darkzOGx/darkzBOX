"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/Brand";
import { useWorkspace } from "@/components/LayoutWrapper";
import styles from "./login.module.css";

export default function Login() {
  const { demo } = useWorkspace();
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const result = await signIn("credentials", {
        redirect: false,
        username: form.get("username"),
        password: form.get("password"),
        callbackUrl: new URLSearchParams(location.search).get("callbackUrl") || "/",
      });
      if (result?.ok && result.url && !result.error) {
        const target = new URL(result.url, location.origin);
        location.assign(target.origin === location.origin ? target.href : "/");
        return;
      }
      setError("Check your workspace username and password.");
    } catch {
      setError("Couldn’t reach the workspace. Try again.");
    }
    setPending(false);
  }
  return (
    <main className={styles.login}>
      <div>
        <Brand />
        <div className="panel p-6 sm:p-8 mt-8">
          <h1 className="text-[26px] font-semibold tracking-tight">
            {demo ? "Explore darkzBOX" : "Welcome back"}
          </h1>
          <p className="muted mt-1 mb-7">
            {demo
              ? "Try the workspace with sample data. No messages leave the demo."
              : "Sign in to your outreach workspace."}
          </p>
          {demo ? (
            <Link href="/" className="btn primary w-full">
              Open demo <ArrowRight size={16} />
            </Link>
          ) : (
            <form className="space-y-5" onSubmit={submit}>
              <label className="block">
                Username
                <input name="username" className="field w-full mt-2" autoComplete="username" required />
              </label>
              <label className="block">
                Password
                <span className="block relative mt-2">
                  <input
                    name="password"
                    className="field w-full pr-12"
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    className="absolute right-3 top-3 muted"
                    type="button"
                    aria-label={show ? "Hide password" : "Show password"}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </label>
              {error && (
                <p role="alert" className="text-rose-300">
                  {error}
                </p>
              )}
              <button type="submit" className="btn primary w-full" disabled={pending}>
                {pending ? "Signing in…" : "Sign in"}
                <ArrowRight size={16} />
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
