import { expect, test } from "vitest";
import { describeActivity } from "../lib/format";

const now = 1_800_000_000_000;
const minute = 60_000;

test.each([
  ["overdue_reminder", "sent", 2 * 24 * 60, "Reminder sent 2 days ago"],
  ["overdue_reminder", "failed", 60, "Reminder failed 1 hour ago"],
  ["request_approved", "sent", 5, "Approval notification sent 5 minutes ago"],
  ["request_created", "pending", 0, "Request notification queued just now"],
] as const)("%s %s", (type, status, minutes, expected) => {
  const event = { type, status, updatedAt: now - minutes * minute };
  expect(describeActivity(event, now)).toBe(expected);
});
