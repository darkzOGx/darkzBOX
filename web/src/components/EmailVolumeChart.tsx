"use client";

import { useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Point } from "@/lib/period";
import styles from "./dashboard.module.css";

export const series = {
  sent: { label: "Sent", color: "#9978ff" },
  opened: { label: "Opened", color: "#56b1ff" },
  replied: { label: "Replied", color: "#37d9ad" },
  bounced: { label: "Bounced", color: "#fbac61" },
};
type Key = keyof typeof series;
export function dateLabel(value: string, monthly = false) {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
    ...(monthly ? { year: "2-digit" } : { day: "numeric" }),
  });
}

export function EmailVolumeChart({
  data,
  monthly,
  analytics = false,
}: {
  data: Point[];
  monthly: boolean;
  analytics?: boolean;
}) {
  const [hidden, setHidden] = useState<Key[]>([]);
  const keys: Key[] = analytics ? ["sent", "opened", "replied", "bounced"] : ["sent", "opened", "replied"];
  const active = keys.filter((key) => !hidden.includes(key));
  const anything = data.some((p) => active.some((k) => p[k] > 0));
  return (
    <section className={"panel " + styles.chart}>
      <div className={styles.chartHead}>
        <h2>Email performance</h2>
        <div className={styles.legend}>
          {keys.map((k) => (
            <button
              key={k}
              aria-pressed={active.includes(k)}
              onClick={() =>
                setHidden(
                  hidden.includes(k) ? hidden.filter((a) => a !== k) : active.length === 1 ? [] : [...hidden, k],
                )
              }
            >
              <i style={{ background: series[k].color }} />
              {series[k].label}
            </button>
          ))}
        </div>
      </div>
      <div
        className={styles.plot}
        role="group"
        aria-label={(monthly ? "Monthly" : "Daily") + " email event counts"}
      >
        {!anything ? (
          <p className="muted grid place-items-center h-full">No matching email events in this period.</p>
        ) : (
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={1}
            initialDimension={{ width: 620, height: 240 }}
          >
            <AreaChart data={data} margin={{ left: 0, right: 9, top: 7, bottom: 0 }}>
              <defs>
                {keys.map((k) => (
                  <linearGradient key={k} id={"fill-" + k} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={series[k].color} stopOpacity={k === "sent" ? 0.32 : 0.15} />
                    <stop offset="100%" stopColor={series[k].color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid vertical={false} stroke="#33333c" strokeDasharray="3 5" />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={31}
                tickFormatter={(v) => dateLabel(v, monthly)}
                tick={{ fill: "#9595a6", fontSize: 11 }}
                dy={9}
              />
              <YAxis
                width={38}
                tickCount={5}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
                tickFormatter={(n) => Intl.NumberFormat("en-US", { notation: "compact" }).format(n)}
                tick={{ fill: "#9595a6", fontSize: 11 }}
                dx={-5}
              />
              <Tooltip
                cursor={{ stroke: "#8f88a2", strokeDasharray: "4 4" }}
                content={({ active: show, payload, label }) =>
                  show && payload?.length ? (
                    <div className={styles.tooltip}>
                      <b>
                        {new Date(String(label)).toLocaleDateString("en-US", {
                          month: "long",
                          year: "numeric",
                          timeZone: "UTC",
                          day: monthly ? undefined : "numeric",
                        })}
                      </b>
                      {payload.map((p) => (
                        <div key={p.name}>
                          <span>
                            <i style={{ background: p.stroke }} />
                            {p.name}
                          </span>
                          {Number(p.value).toLocaleString("en-US")}
                        </div>
                      ))}
                    </div>
                  ) : null
                }
              />
              {active.map((k) => (
                <Area
                  key={k}
                  dataKey={k}
                  name={series[k].label}
                  type="monotone"
                  stroke={series[k].color}
                  strokeWidth={2.4}
                  fill={"url(#fill-" + k + ")"}
                  fillOpacity={1}
                  dot={data.length === 1}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "#15151b" }}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
