import { env } from "../_generated/server";
import { dayInTimeZone } from "./dates";

/** Today in the neighborhood's time zone. This is the only "today" the backend trusts. */
export function serverToday(): string {
  return dayInTimeZone(Date.now(), env.APP_TIMEZONE);
}
