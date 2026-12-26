// Calendar days are "YYYY-MM-DD" strings, so they compare correctly with < and >.
import { ConvexError } from "convex/values";

export type DateRange = { startDate: string; endDate: string };

/** True only for real calendar days: "2026-02-30" is rejected. */
export function isValidDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/** The calendar day at `now` in the given IANA time zone. */
export function dayInTimeZone(now: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Today in the neighborhood's time zone. This is the only "today" the backend trusts. */
export function serverToday(): string {
  return dayInTimeZone(Date.now(), process.env.APP_TIMEZONE ?? "UTC");
}

/** Both ends are inclusive, so sharing a single day counts as an overlap. */
export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export function assertBookableRange(range: DateRange, today: string) {
  if (!isValidDay(range.startDate) || !isValidDay(range.endDate)) {
    throw new ConvexError("Dates must be valid days in YYYY-MM-DD format.");
  }
  if (range.endDate < range.startDate) {
    throw new ConvexError("The end date must not be before the start date.");
  }
  if (range.startDate < today) {
    throw new ConvexError("The start date is in the past.");
  }
}
