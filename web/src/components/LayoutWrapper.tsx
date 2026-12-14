"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Bell,
  PanelLeft,
  Menu,
  Search,
  Plus,
  ArrowUpRight,
  FlaskConical,
  ChevronRight,
  CheckCheck,
} from "lucide-react";
import { findInWorkspace, unreadThreads } from "@/actions/workspace";
import { links, Sidebar } from "./Sidebar";
import { Modal } from "./Modal";
import { Brand } from "./Brand";

const Workspace = createContext({ demo: false, name: "", workers: false });
export const useWorkspace = () => useContext(Workspace);

export function LayoutWrapper({
  children,
  demo,
  name,
  workers,
}: {
  workers: boolean;
  children: React.ReactNode;
  demo: boolean;
  name: string;
}) {
  const path = usePathname();
  const login = path === "/login";
  const [narrow, setNarrow] = useState(false);
  const [overlay, setOverlay] = useState<"nav" | "search" | "help" | "alerts" | null>(null);
  const [unread, setUnread] = useState<Awaited<ReturnType<typeof unreadThreads>>>();
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => setOverlay(null);

  useEffect(() => {
    if (login) return;
    close();
    try {
      setNarrow(localStorage.getItem("darkzbox-nav") === "collapsed");
    } catch {
      /* storage disabled */
    }
    let live = true;
    const refresh = () => {
      if (!document.hidden)
        unreadThreads()
          .then((data) => {
            if (live) setUnread(data);
          })
          .catch(() => {
            if (live) setUnread(undefined);
          });
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    window.addEventListener("darkzbox:inbox", refresh);
    function keys(event: KeyboardEvent) {
      if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || event.key === "?") {
        if (
          document.querySelector("dialog[open]") ||
          (event.key === "?" && (event.target as Element)?.closest("input, textarea, [contenteditable]"))
        )
          return;
        event.preventDefault();
        setOverlay(event.key === "?" ? "help" : "search");
      }
    }
    document.addEventListener("keydown", keys);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("darkzbox:inbox", refresh);
      document.removeEventListener("keydown", keys);
    };
  }, [path, login]);
  useEffect(() => {
    const el = drawer.current;
    if (overlay === "nav") el?.showModal();
    if (overlay === "alerts")
      unreadThreads()
        .then(setUnread)
        .catch(() => setUnread(undefined));
    return () => el?.close();
  }, [overlay]);
  if (login) return <Workspace.Provider value={{ demo, name, workers }}>{children}</Workspace.Provider>;
  const navProps = { close, unread: unread?.count ?? 0, help: () => setOverlay("help") };
  return (
    <Workspace.Provider value={{ demo, name, workers }}>
      <div className={"workspace" + (narrow ? " narrow" : "")}>
        <a className="sr-only focus:not-sr-only focus:absolute focus:z-50" href="#main">
          Skip navigation
        </a>
        <Sidebar {...navProps} />
        <dialog
          ref={drawer}
          className="nav-drawer"
          aria-label="Navigation"
          onCancel={close}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          {overlay === "nav" && <Sidebar {...navProps} />}
        </dialog>
        <div className="main-column">
          <header className="topbar">
            <button
              className="round-control desktop-only"
              aria-label={narrow ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => {
                try {
                  localStorage.setItem("darkzbox-nav", narrow ? "expanded" : "collapsed");
                } catch {
                  /* storage disabled */
                }
                setNarrow(!narrow);
              }}
            >
              <PanelLeft size={19} />
            </button>
            <button
              className="round-control mobile-only"
              aria-label="Open navigation"
              onClick={() => setOverlay("nav")}
            >
              <Menu size={21} />
            </button>
            <Link href="/" className="mobile-only">
              <Brand />
            </Link>
            <span className="divider desktop-only" />
            <button className="search-launch" aria-label="Search workspace" onClick={() => setOverlay("search")}>
              <Search size={17} /> <span className="desktop-only">Search workspace…</span>
              <kbd className="desktop-only">Ctrl K</kbd>
            </button>
            {demo && (
              <button className="demo-indicator" onClick={navProps.help}>
                <FlaskConical size={14} />
                Demo mode
              </button>
            )}
            <span className="divider" />
            <button
              className="round-control bell"
              aria-label="Notifications"
              onClick={() => setOverlay("alerts")}
            >
              <Bell size={19} />
              {!!unread?.count && <i />}
            </button>
          </header>
          <main id="main">{children}</main>
        </div>
      </div>
      {overlay === "search" && <SearchDialog close={close} />}
      {overlay === "alerts" && (
        <Modal title="Unread replies" onClose={close}>
          {!unread ? (
            <p className="muted">Couldn’t load notifications. Check your inbox.</p>
          ) : !unread.count ? (
            <div className="text-center py-8 muted">
              <CheckCheck className="mx-auto mb-3" />
              You’re all caught up.
            </div>
          ) : (
            unread.threads.map((t) => (
              <Link key={t.id} href={"/unibox?lead=" + t.id} className="result-row" onClick={close}>
                <span className="truncate">
                  {t.name}
                  <small>{t.subject}</small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))
          )}
          <Link href="/unibox" className="btn mt-4 w-full" onClick={close}>
            Open Unibox <ArrowUpRight size={15} />
          </Link>
        </Modal>
      )}
      {overlay === "help" && (
        <Modal title={demo ? "Demo workspace" : "Workspace help"} onClose={close}>
          <div className="space-y-5 text-sm leading-relaxed">
            {demo && (
              <p className="rounded-xl bg-violet-400/10 text-violet-200 p-4">
                You’re exploring fictional data. Sending, mailbox sync and live discovery are off. Database
                changes reset on restart. Use sample contacts only.
              </p>
            )}
            <p>
              Start with a{" "}
              <Link className="text-violet-300" href="/campaigns/new" onClick={close}>
                campaign draft
              </Link>
              . Add leads, preview your sequence, then review the schedule before launching. Manage replies in
              Unibox.
            </p>
            <div className="space-y-3">
              {[
                ["Search campaigns, leads and pages", "Ctrl / ⌘ K"],
                ["Help and shortcuts", "?"],
                ["Close a dialog", "Esc"],
              ].map(([label, key]) => (
                <div key={label} className="flex items-center justify-between gap-3 muted">
                  {label}
                  <kbd>{key}</kbd>
                </div>
              ))}
            </div>
            <Link className="btn w-full" href="/settings" onClick={close}>
              Workspace settings <ArrowUpRight size={15} />
            </Link>
          </div>
        </Modal>
      )}
    </Workspace.Provider>
  );
}

type Result = Awaited<ReturnType<typeof findInWorkspace>>[number];
function SearchDialog({ close }: { close: () => void }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState(false);
  const router = useRouter();
  const term = query.trim();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  const pages = [{ label: "New campaign", href: "/campaigns/new", icon: Plus }, ...links]
    .filter((p) => p.label.toLowerCase().includes(term.toLowerCase()))
    .map((p) => ({ label: p.label, href: p.href, hint: "Page" }));
  const rows = [...pages, ...results];
  useEffect(() => {
    let live = true;
    setError(false);
    if (!term) return;
    const timer = setTimeout(
      () =>
        findInWorkspace(term)
          .then((r) => {
            if (live) setResults(r);
          })
          .catch(() => {
            if (live) setError(true);
          }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [term]);
  return (
    <Modal title="Search workspace" onClose={close} className="max-w-[560px]">
      <input
        ref={input}
        placeholder="Search pages, campaigns or leads…"
        className="field w-full mb-3"
        aria-label="Search pages, campaigns or leads"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
          setResults([]);
        }}
        onKeyDown={(e) => {
          if (!rows.length) return;
          if (e.key === "Enter") {
            router.push(rows[index].href);
            close();
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
            setIndex(next);
            document.getElementById("match-" + next)?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      <div className="max-h-[48dvh] overflow-y-auto">
        {rows.map((r, i) => (
          <Link
            id={"match-" + i}
            key={i}
            className={"result-row" + (i === index ? " active" : "")}
            href={r.href}
            onClick={close}
          >
            <span className="truncate">{r.label}</span>
            <small className="truncate">{r.hint}</small>
          </Link>
        ))}
        {!rows.length && (
          <p className="muted px-2 py-4">{error ? "Search unavailable. Try again." : "No matches"}</p>
        )}
      </div>
    </Modal>
  );
}
