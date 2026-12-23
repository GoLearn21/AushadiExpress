import { describe, expect, it } from "vitest";
import { daylight } from "../src/daylight.js";
import { dayFromIso } from "../src/zone.js";

/** Rise and set as published by the US Naval Observatory (aa.usno.navy.mil, "one day" tables). */
const published: Array<[string, number, number, string, string, number, number]> = [
  ["New York, midwinter", 40.80, -73.97, "2026-12-22", "America/New_York", 7 * 60 + 17, 16 * 60 + 32],
  ["New York, midsummer", 40.80, -73.97, "2027-06-21", "America/New_York", 5 * 60 + 25, 20 * 60 + 31],
  ["Phoenix, no daylight saving", 33.45, -112.07, "2027-07-04", "America/Phoenix", 5 * 60 + 23, 19 * 60 + 42],
];
describe("daylight on a court without lights (Seam 2)", () => {
  it.each(published)("%s", (_, lat, lon, day, tz, rise, set) => {
    const d = daylight(lat, lon, dayFromIso(day), tz);
    expect(Math.abs(d.lightAtMinute - rise)).toBeLessThanOrEqual(2);
    expect(Math.abs(d.darkAtMinute - set)).toBeLessThanOrEqual(2);
  });
  it("runs to midnight where the sun sets after it", () => {
    // Fairbanks, midsummer: up at 2:57 am, down at 12:47 am the next day.
    const d = daylight(64.84, -147.72, dayFromIso("2027-06-21"), "America/Anchorage");
    expect(Math.abs(d.lightAtMinute - 177)).toBeLessThanOrEqual(3);
    expect(d.darkAtMinute).toBe(1440);
  });
  it("copes where the sun doesn't rise or doesn't set", () => {
    expect(daylight(71.29, -156.79, dayFromIso("2026-12-22"), "America/Anchorage")).toEqual({ lightAtMinute: 720, darkAtMinute: 720 });
    expect(daylight(71.29, -156.79, dayFromIso("2027-06-21"), "America/Anchorage")).toEqual({ lightAtMinute: 0, darkAtMinute: 1440 });
  });
});
