"use client";

import Link from "next/link";
import { ArrowRight, MailOpen, Send, Reply, MousePointerClick, CircleAlert, Bot } from "lucide-react";
import { useState } from "react";
import { getActivityLogs } from "@/actions/activity";
import { Modal } from "./Modal";
import styles from "./dashboard.module.css";

const events = {
  SENT: ["Email sent to", Send, "#ab8aff"],
  OPENED: ["Opened by", MailOpen, "#66b9ff"],
  REPLIED: ["Reply from", Reply, "#45dfae"],
  AI_REPLY: ["AI reply to", Bot, "#ee92dd"],
  CLICKED: ["Link clicked by", MousePointerClick, "#f5b672"],
  BOUNCED: ["Bounce from", CircleAlert, "#ff987d"],
  FAILED: ["Failed to send to", CircleAlert, "#ff987d"],
} as const;
type Feed = Awaited<ReturnType<typeof getActivityLogs>>;
function EventRow({ item, full = false }: { item: Feed[number]; full?: boolean }) {
  const [action, Icon, color] = events[item.type as keyof typeof events];
  const age = item.age;
  return (
    <Link href={item.href} className={styles.event}>
      <span style={{ background: color + "18", color }}>
        <Icon size={16} strokeWidth={2} />
      </span>
      <div>
        <p>
          {action} <strong>{item.name}</strong>
        </p>
        <small>{item.target}</small>
      </div>
      <time dateTime={item.time} title={item.time}>
        {full
          ? new Date(item.time).toLocaleString("en-US", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              timeZone: "UTC",
              timeZoneName: "short",
            })
          : age < 1
            ? "now"
            : age < 60
              ? age + "m"
              : age < 1440
                ? Math.floor(age / 60) + "h"
                : Math.floor(age / 1440) + "d"}
      </time>
    </Link>
  );
}

export function RecentActivity({ feed }: { feed: Feed }) {
  const [open, setOpen] = useState(false);
  const [extra, setExtra] = useState<Feed>([]);
  const [loading, setLoading] = useState(false);
  const [finished, setFinished] = useState(feed.length < 25);
  const [error, setError] = useState(false);
  async function more() {
    setLoading(true);
    setError(false);
    try {
      const page = await getActivityLogs(feed.length + extra.length);
      setExtra([...extra, ...page]);
      setFinished(page.length < 25);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className={"panel " + styles.activity}>
      <header>
        <h2>Recent activity</h2>
        {!!feed.length && (
          <button onClick={() => setOpen(true)} className={styles.textLink}>
            View all <ArrowRight size={14} />
          </button>
        )}
      </header>
      {!feed.length && (
        <div className="muted text-center my-auto text-sm">New mail activity will appear here.</div>
      )}
      {feed.slice(0, 5).map((item) => (
        <EventRow key={item.id} item={item} />
      ))}
      {open && (
        <Modal title="Recent activity" className="max-w-[600px]" onClose={() => setOpen(false)}>
          {[...feed, ...extra].map((item) => (
            <EventRow item={item} full key={item.id} />
          ))}
          {error && <p role="alert">Could not load more activity.</p>}
          {!finished && (
            <button className="btn w-full mt-2" disabled={loading} onClick={more}>
              {loading ? "Loading…" : "Load more"}
            </button>
          )}
        </Modal>
      )}
    </section>
  );
}
