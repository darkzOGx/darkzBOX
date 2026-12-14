import assert from "node:assert/strict";
import test from "node:test";
import { compare, emptyCounts, metrics, reportPeriod, timeline } from "../src/lib/period";
import { eligibleForStep, isInSendingWindow } from "../src/lib/sending-window";
import { DateTime } from "luxon";

test("periods include today UTC and do not share a boundary day", () => {
  const period = reportPeriod("7", new Date("2024-03-02T23:55:00-06:00"));
  assert.equal(period.end.toISOString(), "2024-03-04T00:00:00.000Z");
  assert.equal(period.start.toISOString(), "2024-02-26T00:00:00.000Z");
  assert.equal(period.previous.toISOString(), "2024-02-19T00:00:00.000Z");
  assert.equal(reportPeriod("NaN").days, 30);
  assert.equal(reportPeriod("0").days, 0);
});

test("daily series preserves gaps, leap days and empty days", () => {
  const points = timeline(
    [{ ...emptyCounts, sent: 5, date: "2024-02-29" }],
    new Date("2024-02-28"),
    new Date("2024-03-02"),
    false,
  );
  assert.deepEqual(
    points.map((p) => p.sent),
    [0, 5, 0],
  );
  assert.deepEqual(
    timeline([], new Date("2025-12-31"), new Date("2026-02-01"), true).map((p) => p.date),
    ["2025-12-01", "2026-01-01"],
  );
});

test("rates use contacted leads, changes have separate units, and a missing baseline stays missing", () => {
  assert.equal(metrics(emptyCounts).openRate, null);
  const stats = metrics({ ...emptyCounts, sent: 300, opened: 201, reached: 100, readers: 65, responders: 4 });
  assert.deepEqual(stats, { sent: 300, openRate: 65, replyRate: 4, bounced: 0 });
  assert.equal(compare(10, 0, false), null);
  assert.equal(compare(10, null, true), null);
  assert.equal(compare(10, 8, true), 2);
  assert.equal(compare(10, 8, false), 25);
});

test("a paused, moved, stale, or non-contactable lead cannot advance", () => {
  const lead = { campaignId: "one", campaign: { status: "ACTIVE" }, status: "PENDING", currentStep: 0 };
  assert.ok(eligibleForStep(lead, "one", 1));
  assert.ok(!eligibleForStep({ ...lead, campaign: { status: "DRAFT" } }, "one", 1));
  assert.ok(!eligibleForStep({ ...lead, campaign: { status: "PAUSED" } }, "one", 1));
  assert.ok(!eligibleForStep(lead, "two", 1));
  assert.ok(!eligibleForStep(lead, "one", 2));
  for (const status of ["REPLIED", "UNSUBSCRIBED", "COMPLETED", "BOUNCED"]) {
    assert.ok(!eligibleForStep({ ...lead, status }, "one", 1));
  }
});

test("windows respect local weekdays, daylight saving and exclusive end time", () => {
  const schedule = { days: [1], start: "09:00", end: "17:00", timezone: "America/Chicago" };
  assert.ok(isInSendingWindow(schedule, DateTime.fromISO("2026-03-09T14:00Z")));
  assert.ok(!isInSendingWindow(schedule, DateTime.fromISO("2026-03-09T22:00Z")));
  assert.ok(!isInSendingWindow(schedule, DateTime.fromISO("2026-03-08T14:00Z")));
  assert.ok(!isInSendingWindow({ ...schedule, timezone: "" }));
  assert.ok(!isInSendingWindow(null));
});
