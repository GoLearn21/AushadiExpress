/** How things are put to the Operator: short, and with a name, a day and a deadline. */
import type { ScoreReport } from "@rally/domain/canon";
import { scoreWords, winner } from "@rally/domain/score";
import { localNow } from "@rally/domain/zone";
import { clock, whenWords } from "../../words.js";

const MINUTE = 60_000;

/** `whenWords` for the last week and what is coming; before that, the date. */
export function when(at: Date, now: Date, tz: string): string {
  const { today, minute } = localNow(at, tz);
  return localNow(now, tz).today - today < 7 ? whenWords(at, now, tz)
    : `${new Date(today * 1440 * MINUTE).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })}, ${clock(minute)}`;
}
/** "Due in 40 minutes", "3 days late". */
export function due(at: Date, now: Date): string {
  const minutes = Math.round((at.getTime() - now.getTime()) / MINUTE), n = Math.abs(minutes);
  const [x, unit] = n < 60 ? [n, "minute"] : n < 48 * 60 ? [Math.round(n / 60), "hour"] : [Math.round(n / 1440), "day"], long = `${x} ${unit}${x === 1 ? "" : "s"}`;
  return minutes >= 0 ? `Due in ${long}` : `${long} late`;
}
/** A score nobody has to work out whose games are whose. */
export function scoreSaid(r: ScoreReport, names: readonly [string, string]): string {
  if (r.outcome === "walkover" || r.outcome === "double_default") return "Not played";
  const won = winner(r), sets = scoreWords({ outcome: "completed", sets: r.sets }, won ?? 0);
  return won === null ? `Unfinished, with ${names[0]} at ${sets}` : r.outcome === "retired" ? `${names[won]} won ${sets} when ${names[r.side]} stopped early` : `${names[won]} won ${sets}`;
}

export const REPORT_WORDS: Record<string, string> = { in_danger: "In danger", threatened: "Threatened", harassed: "Harassed", unsafe_play: "Unsafe play", not_who_they_said: "Not who they said they were", other: "Something else" };
const CHANNELS: Record<string, string> = { sms: "text", web_push: "notification", email: "email", operator: "message to you" };
export const channelWords = (channel: string) => CHANNELS[channel] ?? channel;
/** What a correction says about a court. */
export function correctionWords(field: string, value: string): string {
  switch (field) {
    case "has_lights": return value === "yes" ? "has lights" : "has no lights";
    case "surface": return `has a ${value} surface`;
    case "limit_minutes": return value === "none" ? "has no time limit" : `has a ${value} minute limit`;
    default: return value === "yes" ? "is closed" : "is open";
  }
}
