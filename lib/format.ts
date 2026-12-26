import type { Doc } from "@/convex/_generated/dataModel";

type Activity = Pick<
  Doc<"automationEvents">,
  "type" | "status" | "updatedAt"
>;

const EVENT_LABELS: Record<Activity["type"], string> = {
  request_created: "Request notification",
  request_approved: "Approval notification",
  request_declined: "Decline notification",
  request_cancelled: "Cancellation notification",
  request_returned: "Return notification",
  overdue_reminder: "Reminder",
};

const STATUS_LABELS: Record<Activity["status"], string> = {
  pending: "queued",
  sent: "sent",
  failed: "failed",
};

export function timeAgo(then: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 1) return "just now";
  const [value, unit] =
    minutes < 60
      ? [minutes, "minute"]
      : minutes < 60 * 24
        ? [Math.floor(minutes / 60), "hour"]
        : [Math.floor(minutes / (60 * 24)), "day"];
  return `${value} ${unit}${value === 1 ? "" : "s"} ago`;
}

/** For example "Reminder sent 2 days ago". */
export function describeActivity(event: Activity, now: number): string {
  return `${EVENT_LABELS[event.type]} ${STATUS_LABELS[event.status]} ${timeAgo(event.updatedAt, now)}`;
}

export function formatRange(startDate: string, endDate: string): string {
  return startDate === endDate ? startDate : `${startDate} to ${endDate}`;
}

/** The viewer's own calendar day. Display only: the server checks dates itself. */
export function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
