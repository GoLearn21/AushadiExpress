/**
 * Wall-clock time in a Market's timezone. Slots are counted in local wall-clock half hours, so this
 * is the only place daylight saving exists. Runs on the server; the phone never does date arithmetic.
 */
import { SLOTS_PER_DAY, dayOf, minuteOf } from "./availability.js";

const MINUTE = 60_000, DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();
const format = (tz: string) => formats.get(tz) ?? formats.set(tz, new Intl.DateTimeFormat("en-US", {
  timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
})).get(tz)!;

/** The local wall clock, written as if it were UTC. */
function wall(at: Date, tz: string): number {
  const p = Object.fromEntries(format(tz).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!);
}

export type LocalNow = { /** Days since 1970, local. */ today: number; weekday: number; minute: number };
export function localNow(at: Date, tz: string): LocalNow {
  const w = wall(at, tz), today = Math.floor(w / DAY);
  return { today, weekday: (today + 4) % 7, minute: Math.floor((w - today * DAY) / MINUTE) };
}

/**
 * A local day and minute as an instant. In the autumn's repeated hour the first one is meant; in the
 * spring's missing hour the clock has already moved on, so the time after the jump is meant.
 */
export function toInstant(day: number, minute: number, tz: string): Date {
  const want = day * DAY + minute * MINUTE;
  const offsets = [want - DAY, want + DAY].map((t) => wall(new Date(t), tz) - t);
  const fits = offsets.map((o) => want - o).filter((t) => wall(new Date(t), tz) === want);
  return new Date(fits.length ? Math.min(...fits) : want - offsets[0]!);
}

export const slotToInstant = (slot: number, today: number, tz: string) => toInstant(today + dayOf(slot), minuteOf(slot), tz);
/** Negative for days already gone. */
export function instantToSlot(at: Date, today: number, tz: string): number {
  const n = localNow(at, tz);
  return (n.today - today) * SLOTS_PER_DAY + Math.floor(n.minute / 30);
}

export const isoDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const dayFromIso = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
