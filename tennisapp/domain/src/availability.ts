/**
 * Availability as bits: 21 days x 48 half-hour slots, counted from midnight today in the Market's
 * timezone. Same layout as the Kotlin reference (Availability.kt), held in a bigint.
 */
export const DAYS = 21;
export const SLOTS_PER_DAY = 48;
export const TOTAL_SLOTS = DAYS * SLOTS_PER_DAY;

export type Mask = bigint;
export const EMPTY: Mask = 0n;

export const slotOf = (day: number, minute: number) => day * SLOTS_PER_DAY + Math.floor(minute / 30);
export const dayOf = (slot: number) => Math.floor(slot / SLOTS_PER_DAY);
export const minuteOf = (slot: number) => (slot % SLOTS_PER_DAY) * 30;

/** Bits for [fromMinute, toMinute) on one day. */
export function window(day: number, fromMinute: number, toMinute: number): Mask {
  if (day < 0 || day >= DAYS) return EMPTY;
  const lo = Math.max(0, Math.ceil(fromMinute / 30));
  const hi = Math.min(SLOTS_PER_DAY, Math.floor(toMinute / 30));
  if (hi <= lo) return EMPTY;
  return ((1n << BigInt(hi - lo)) - 1n) << BigInt(day * SLOTS_PER_DAY + lo);
}

export const union = (masks: Mask[]): Mask => masks.reduce((a, b) => a | b, EMPTY);

const BOUNDARY: Mask[] = [];
/** Starts from which `n` slots still fit before midnight. */
function startsWithin(n: number): Mask {
  return (BOUNDARY[n] ??= union(
    Array.from({ length: DAYS }, (_, d) => window(d, 0, (SLOTS_PER_DAY - n + 1) * 30)),
  ));
}

/** Start slots with `n` consecutive free slots inside the same day; never chains across midnight. */
export function contiguous(mask: Mask, n: number): Mask {
  if (n < 1) throw new Error("n must be >= 1");
  let acc = mask;
  for (let k = 1; k < n; k++) acc &= mask >> BigInt(k);
  return acc & startsWithin(n);
}

export function slots(mask: Mask): number[] {
  const out: number[] = [];
  for (let i = 0, m = mask; m > 0n && i < TOTAL_SLOTS; i++, m >>= 1n) if (m & 1n) out.push(i);
  return out;
}
