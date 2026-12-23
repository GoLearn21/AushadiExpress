import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EMPTY, TOTAL_SLOTS, dayOf, minuteOf, slotOf, slots, union, window } from "../src/availability.js";
import { maskOf, windowsOf } from "../src/free.js";
import { dayFromIso, isoDay, slotToInstant } from "../src/zone.js";

const fx = JSON.parse(readFileSync(new URL("../../fixtures/free/v1.json", import.meta.url), "utf8"));

describe("weekly and dated windows as three weeks of half hours (ticket 07)", () => {
  it.each<any>(fx.expand)("$name", ({ today, timezone, windows, gives }) => {
    const start = dayFromIso(today), all = slots(maskOf(windows, start));
    // Every half hour asked for, and no other.
    expect(all.map((s) => `${isoDay(start + dayOf(s))} ${minuteOf(s)}`)).toEqual(
      gives.flatMap((g: any) => Array.from({ length: (g.to - g.from) / 30 }, (_, i) => `${g.date} ${g.from + i * 30}`)));
    for (const g of gives) expect(slotToInstant(slotOf(dayFromIso(g.date) - start, g.from), start, timezone).toISOString()).toBe(g.startsAt);
  });
  it("adds overlapping windows together", () => {
    const day = dayFromIso("2026-12-22");
    expect(maskOf([{ date: "2026-12-22", from: 480, to: 600 }, { weekday: 2, from: 540, to: 660 }], day) & window(0, 0, 1440)).toBe(window(0, 480, 660));
  });
  it("never reaches past the last half hour", () => {
    expect(maskOf([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 0, to: 1440 })), 20_000)).toBe((1n << BigInt(TOTAL_SLOTS)) - 1n);
  });
});

describe("times said out loud, as windows", () => {
  it.each<any>(fx.collapse)("$name", ({ today, spoken, windows }) => {
    const start = dayFromIso(today);
    const mask = union(spoken.map(([date, from, to]: [string, number, number]) => window(dayFromIso(date) - start, from, to)));
    expect(windowsOf(mask, start)).toEqual(windows);
    expect(maskOf(windows, start)).toBe(mask);
  });
  it("makes nothing of nothing", () => expect(windowsOf(EMPTY, 20_000)).toEqual([]));
});
