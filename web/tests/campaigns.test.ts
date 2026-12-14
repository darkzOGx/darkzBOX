import assert from "node:assert/strict";
import test from "node:test";
import {
  balanceVariants,
  defaultSchedule,
  messageText,
  previewText,
  readSchedule,
  scheduleError,
  scheduleLabel,
  sequenceError,
  summarizeCampaign,
} from "../src/app/campaigns/model";

const step = { subject: "Welcome", body: "<p>Hi!</p>", waitDays: 0, variants: [] };

test("one contact can send multiple replies or open more than once", () => {
  const stats = summarizeCampaign([
    { leadId: "1", type: "OPENED" },
    { leadId: "1", type: "OPENED" },
    { leadId: "1", type: "REPLIED" },
    { leadId: "1", type: "REPLIED" },
    { leadId: "1", type: "SENT" },
    { leadId: "1", type: "SENT" },
    { leadId: "2", type: "SENT" },
    { leadId: "other", type: "OPENED" },
    { leadId: null, type: "SENT" },
  ]);
  assert.deepEqual(stats, { sent: 4, reached: 2, opened: 1, replied: 1, openRate: "50.0%", replyRate: "50.0%" });
  assert.equal(summarizeCampaign([]).openRate, "—");
});

test("legacy weekdays can be edited, but a missing zone cannot pass the launch check", () => {
  const legacy = readSchedule('{"days":["Sun","Wed","Wed","Mon"],"start":"09:00","end":"17:00"}');
  assert.ok(legacy);
  assert.deepEqual(legacy.days, [1, 3, 7]);
  assert.match(scheduleError(legacy), /time zone/);
  assert.equal(scheduleLabel(legacy), "Mon, Wed, Sun");
  assert.equal(scheduleLabel(defaultSchedule), "Mon – Fri");
  assert.equal(readSchedule("bad json"), null);
});

test("sending windows require a valid zone, sending day, and ordered 24-hour times", () => {
  assert.equal(scheduleError({ ...defaultSchedule, timezone: "America/Chicago" }), "");
  for (const override of [
    { timezone: "Unknown" },
    { days: [] },
    { end: "09:00" },
    { start: "9:00" },
    { end: "25:00" },
  ]) {
    assert.ok(scheduleError({ ...defaultSchedule, ...override }));
  }
});

test("three-way split totals 100 and preserves the remaining variant IDs", () => {
  const variants = balanceVariants(["a", "c", "d"].map((id) => ({ ...step, id, name: id, weight: 25 })));
  assert.deepEqual(
    variants.map((v) => [v.id, v.name, v.weight]),
    [
      ["a", "A", 34],
      ["c", "B", 33],
      ["d", "C", 33],
    ],
  );
  assert.equal(sequenceError([{ ...step, variants }]), "");
  variants[0].weight = 33;
  assert.match(sequenceError([{ ...step, variants }], true), /100%/);
});

test("a partial draft is allowed, launch checks every step including follow-ups", () => {
  const steps = [step, { ...step, body: "<p>&nbsp;</p>" }];
  assert.equal(sequenceError(steps, true), "");
  assert.match(sequenceError(steps), /Step 2/);
  assert.match(sequenceError([{ ...step, waitDays: -1 }]), /whole number/);
  assert.match(sequenceError([{ ...step, subject: " " }]), /subject/);
});

test("preview renders text with repeatable spintax, either variable style, and missing fields", () => {
  const recipient = { email: "ash@example.com", firstName: "Ash", companyName: "Studio $& Co." };
  const content = messageText("<p>{Hi|Hello} {{firstName}}</p><p>{companyName} &amp; {email}{lastName}</p>");
  assert.equal(previewText(content, recipient), "Hi Ash\n\nStudio $& Co. & ash@example.com");
});
