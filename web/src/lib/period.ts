export const ranges = [7, 14, 30, 90, 0] as const;
export function reportPeriod(input?: string, now = new Date()) {
  const days = ranges.find((n) => String(n) === input) ?? 30;
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(days ? +end - days * 86400000 : 0);
  const previous = new Date(days ? +start - days * 86400000 : 0);
  return { days, end, start, previous };
}

export const emptyCounts = { sent: 0, opened: 0, replied: 0, bounced: 0, reached: 0, readers: 0, responders: 0 };
export type Counts = typeof emptyCounts;
export type Point = Counts & { date: string };

export function timeline(rows: Point[], start: Date, end: Date, monthly: boolean) {
  const lookup = new Map(rows.map((row) => [row.date, row]));
  const date = new Date(start);
  if (monthly) date.setUTCDate(1);
  const points: Point[] = [];
  while (date < end) {
    const key = date.toISOString().slice(0, 10);
    points.push(lookup.get(key) ?? { date: key, ...emptyCounts });
    if (monthly) date.setUTCMonth(date.getUTCMonth() + 1);
    else date.setUTCDate(date.getUTCDate() + 1);
  }
  return points;
}

export function metrics(c: Counts) {
  return {
    sent: c.sent,
    openRate: c.reached ? (100 * c.readers) / c.reached : null,
    replyRate: c.reached ? (100 * c.responders) / c.reached : null,
    bounced: c.bounced,
  };
}

export function compare(value: number | null, previous: number | null, isRate: boolean) {
  if (value == null || previous == null || (!isRate && previous === 0)) return null;
  return Number(((value - previous) * (isRate ? 1 : 100 / previous)).toFixed(1));
}
