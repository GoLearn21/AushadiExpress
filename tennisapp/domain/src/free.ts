/**
 * What people declare, as half hours on the wall, and back. A window is weekly or for one date; the
 * mask counts from the Market's today, so a clock change never moves anybody's Saturday morning.
 */
import { DAYS, EMPTY, SLOTS_PER_DAY, window, type Mask } from "./availability.js";
import { dayFromIso, isoDay } from "./zone.js";

/** Weekday 0 is Sunday. `date` is "2026-12-26". Minutes after midnight, on the half hour. */
export type FreeWindow = { weekday: number; from: number; to: number } | { date: string; from: number; to: number };

export const weekdayOf = (day: number) => (day + 4) % 7;

export function maskOf(windows: FreeWindow[], today: number): Mask {
  let mask = EMPTY;
  for (const w of windows) {
    if ("date" in w) mask |= window(dayFromIso(w.date) - today, w.from, w.to);
    else for (let d = (w.weekday - weekdayOf(today) + 7) % 7; d < DAYS; d += 7) mask |= window(d, w.from, w.to);
  }
  return mask;
}

/** The same half hours in all three weeks are a weekly rule; whatever is left over is for its date. */
export function windowsOf(mask: Mask, today: number): FreeWindow[] {
  const days = Array.from({ length: DAYS }, (_, d) => dayBits(mask, d));
  const weekly = days.slice(0, 7).map((bits, d) => bits & days[d + 7]! & days[d + 14]!);
  return [
    ...weekly.flatMap((bits, d) => runs(bits).map((r) => ({ weekday: weekdayOf(today + d), ...r }))),
    ...days.flatMap((bits, d) => runs(bits & ~weekly[d % 7]!).map((r) => ({ date: isoDay(today + d), ...r }))),
  ];
}

export const dayBits = (mask: Mask, day: number): Mask => BigInt.asUintN(SLOTS_PER_DAY, mask >> BigInt(day * SLOTS_PER_DAY));

/** One day's bits as the longest windows that cover them. */
export function runs(bits: Mask): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  for (let s = 0; s < SLOTS_PER_DAY; s++) {
    if (!(bits >> BigInt(s) & 1n)) continue;
    const last = out.at(-1);
    if (last?.to === s * 30) last.to += 30;
    else out.push({ from: s * 30, to: s * 30 + 30 });
  }
  return out;
}
