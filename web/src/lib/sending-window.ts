import { DateTime } from "luxon";
import { readSchedule, scheduleError } from "../app/campaigns/model";

export function isInSendingWindow(input: unknown, at: DateTime = DateTime.utc()): boolean {
  const schedule = readSchedule(input);
  if (!schedule || scheduleError(schedule)) return false;
  const local = at.setZone(schedule.timezone);
  const time = local.toFormat("HH:mm");
  return schedule.days.includes(local.weekday) && time >= schedule.start && time < schedule.end;
}

export function eligibleForStep(
  lead: { campaignId: string; campaign: { status: string }; currentStep: number; status: string },
  campaignId: string,
  stepOrder: number,
) {
  return (
    lead.campaignId === campaignId &&
    lead.campaign.status === "ACTIVE" &&
    ["PENDING", "CONTACTED"].includes(lead.status) &&
    lead.currentStep + 1 === stepOrder
  );
}
