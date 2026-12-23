/** Dates and names as a person would write them, in the Market's own timezone. */
import { localNow } from "@rally/domain/zone";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const clock = (minute: number) => {
  const h = Math.floor(minute / 60), m = minute % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};
/** "today, 6 pm", "Saturday, 10 am", "Saturday next week, 10 am". */
export function whenWords(at: Date, now: Date, tz: string): string {
  const then = localNow(at, tz), days = then.today - localNow(now, tz).today;
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : days < -1 ? `last ${DAYS[then.weekday]}` : `${DAYS[then.weekday]}${days >= 14 ? " in two weeks" : days >= 7 ? " next week" : ""}`;
  return `${day}, ${clock(then.minute)}`;
}
