import { replyText as messageText } from "../../components/reply-text";
import { replaceVariables } from "../../lib/spintax";

export { messageText };
export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export type Schedule = { days: number[]; start: string; end: string; timezone: string };
export type Message = { subject: string | null; body: string };
export type Variant = Message & { id?: string; name: string; weight: number };
export type SequenceStep = Message & { waitDays: number; variants: Variant[] };
export type Recipient = {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  companyName?: string | null;
};

export const defaultSchedule: Schedule = {
  days: [1, 2, 3, 4, 5],
  start: "09:00",
  end: "17:00",
  timezone: "UTC",
};

// Older forms wrote short day names and omitted the time zone. The worker
// requires ISO weekday numbers and a zone, so never present a fallback as live.
export function readSchedule(value: unknown): Schedule | null {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const { days, start, end, timezone } = value as Record<string, unknown>;
  if (!Array.isArray(days) || typeof start !== "string" || typeof end !== "string") return null;
  const normalized = days
    .map((day) => (typeof day === "string" ? weekdays.indexOf(day) + 1 : day))
    .filter((day) => Number.isInteger(day) && day > 0 && day <= 7);
  return {
    days: [...new Set<number>(normalized)].sort(),
    start,
    end,
    timezone: typeof timezone === "string" ? timezone : "",
  };
}

export function scheduleError(schedule: Schedule) {
  if (!schedule.days.length) return "Select at least one sending day.";
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!validTime.test(schedule.start) || !validTime.test(schedule.end) || schedule.start >= schedule.end) {
    return "Choose a start time earlier than the end time on the same day.";
  }
  try {
    Intl.DateTimeFormat("en", { timeZone: schedule.timezone });
  } catch {
    return "Choose a valid time zone.";
  }
  return "";
}

export function scheduleLabel(schedule: Schedule) {
  const days = schedule.days.map((day) => weekdays[day - 1]);
  if (days.length === 7) return "Every day";
  if (days.length > 2 && schedule.days.at(-1)! - schedule.days[0] === days.length - 1) {
    return days[0] + " – " + days.at(-1);
  }
  return days.join(", ");
}

export function balanceVariants(variants: Variant[]) {
  const weight = Math.floor(100 / variants.length);
  return variants.map((variant, index) => ({
    ...variant,
    name: String.fromCharCode(65 + index),
    weight: weight + (index < 100 % variants.length ? 1 : 0),
  }));
}

export function sequenceError(steps: SequenceStep[], allowUnfinished = false) {
  if (!steps.length) return "Add a message to the sequence.";
  for (const [index, step] of steps.entries()) {
    const label = "Step " + (index + 1);
    if (!Number.isInteger(step.waitDays) || step.waitDays < 0 || step.waitDays > 36500)
      return label + " needs a whole number of days from 0 to 36,500.";
    const { variants } = step;
    if (
      variants.length &&
      (variants.length < 2 ||
        variants.some((v) => !Number.isInteger(v.weight) || v.weight < 1) ||
        variants.reduce((sum, v) => sum + v.weight, 0) !== 100)
    ) {
      return label + " needs at least two positive, whole percentages totaling 100%.";
    }
    if (
      !allowUnfinished &&
      (variants.length ? variants : [step]).some((v) => !v.subject?.trim() || !messageText(v.body))
    )
      return label + " needs a subject and message for every version.";
  }
  return "";
}

/** Pick the first spintax option so changing recipients keeps the copy stable. */
export function previewText(text: string, recipient: Recipient) {
  const sample = text.replace(/\{([^{}]*\|[^{}]*)\}/g, (_, options: string) => options.split("|")[0]);
  const { firstName, lastName, companyName, email } = recipient;
  return replaceVariables(sample, { firstName, lastName, companyName, email });
}

// Count messages separately from distinct contacts. Only a contacted lead
// belongs in the denominator, even if earlier imports included inbox activity.
export function summarizeCampaign(logs: { type: string; leadId: string | null }[]) {
  const reached = new Set<string>();
  const opened = new Set<string>();
  const replied = new Set<string>();
  let sent = 0;
  for (const log of logs) {
    if (log.type !== "SENT") continue;
    sent++;
    if (log.leadId) reached.add(log.leadId);
  }
  for (const log of logs) {
    if (!log.leadId || !reached.has(log.leadId)) continue;
    if (log.type === "OPENED") opened.add(log.leadId);
    if (log.type === "REPLIED") replied.add(log.leadId);
  }
  const rate = (count: number) => (reached.size ? ((100 * count) / reached.size).toFixed(1) + "%" : "—");
  return {
    sent,
    reached: reached.size,
    opened: opened.size,
    replied: replied.size,
    openRate: rate(opened.size),
    replyRate: rate(replied.size),
  };
}
