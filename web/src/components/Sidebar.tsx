"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  Inbox,
  Send,
  Settings2,
  Users,
  ChartNoAxesCombined,
  Bot,
  ShieldBan,
  Radio,
  Globe2,
  LogOut,
  CircleHelp,
  X,
} from "lucide-react";
import { Brand } from "./Brand";
import { useWorkspace } from "./LayoutWrapper";

export const links = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Campaigns", href: "/campaigns", icon: Send },
  { label: "Unibox", href: "/unibox", icon: Inbox },
  { label: "Leads", href: "/leads", icon: Users },
  { label: "Analytics", href: "/analytics", icon: ChartNoAxesCombined },
  { label: "Sender", href: "/sender", icon: Radio },
  { label: "Discovery", href: "/scraper", icon: Globe2 },
  { label: "Reply Guy", href: "/reply-guy", icon: Bot },
  { label: "Blocklist", href: "/blocklist", icon: ShieldBan },
  { label: "Settings", href: "/settings", icon: Settings2 },
];

export function Sidebar({ help, close, unread }: { help: () => void; close: () => void; unread: number }) {
  const path = usePathname();
  const { name, demo } = useWorkspace();
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();

  function item({ label, href, icon: Icon }: (typeof links)[number]) {
    const active = href === path || (href !== "/" && path.startsWith(href + "/"));
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        aria-label={label}
        className="nav-link"
        onClick={close}
        title={label}
      >
        <Icon size={18} strokeWidth={1.8} />
        <span>{label}</span>
        {href === "/unibox" && unread > 0 && <b>{unread > 99 ? "99+" : unread}</b>}
      </Link>
    );
  }
  return (
    <aside className="sidebar">
      <div className="side-brand">
        <Link href="/" onClick={close} aria-label="darkzBOX home">
          <Brand />
        </Link>
        <button className="round-control mobile-only" aria-label="Close navigation" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <nav aria-label="Main navigation">
        <div className="nav-group">
          <h2>Workspace</h2>
          {links.slice(0, 5).map(item)}
        </div>
        <div className="nav-group">
          <h2>Tools</h2>
          {links.slice(5, -1).map(item)}
        </div>
        <div className="nav-group nav-bottom">
          {item(links[links.length - 1])}
          <button className="nav-link" title="Help & shortcuts" aria-label="Help & shortcuts" onClick={help}>
            <CircleHelp size={18} strokeWidth={1.8} />
            <span>Help & shortcuts</span>
          </button>
        </div>
      </nav>
      <footer>
        <button className="profile" title={demo ? "About demo mode" : "Workspace help"} onClick={help}>
          <span>{initials}</span>
          <span>
            <strong>{name}</strong>
            <small>{demo ? "Demo workspace" : "Administrator"}</small>
          </span>
        </button>
        {!demo && (
          <button
            title="Sign out"
            aria-label="Sign out"
            className="round-control"
            onClick={async () => {
              await signOut({ redirect: false });
              location.replace("/login");
            }}
          >
            <LogOut size={17} />
          </button>
        )}
      </footer>
    </aside>
  );
}
