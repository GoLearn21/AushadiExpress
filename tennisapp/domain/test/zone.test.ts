import { describe, expect, it } from "vitest";
import { dayFromIso, instantToSlot, localNow, slotToInstant, toInstant } from "../src/zone.js";

const NY = "America/New_York", PHX = "America/Phoenix";
const at = (iso: string) => new Date(iso);

describe("wall-clock time in a Market (Seam 2)", () => {
  it("knows the local day, weekday and minute", () => {
    // 2026-12-22 is a Tuesday. 03:30 UTC on the 23rd is still Tuesday evening in New York.
    expect(localNow(at("2026-12-23T03:30:00Z"), NY)).toEqual({ today: dayFromIso("2026-12-22"), weekday: 2, minute: 22 * 60 + 30 });
  });
  // US clocks: forward 2027-03-14 02:00, back 2027-11-07 02:00. Instants from the IANA rules.
  it.each([
    ["2027-03-13", 600, NY, "2027-03-13T15:00:00Z"],
    ["2027-03-14", 600, NY, "2027-03-14T14:00:00Z"],
    ["2027-03-14", 150, NY, "2027-03-14T07:30:00Z"], // 02:30 does not exist; 03:30 daylight time
    ["2027-11-07", 90, NY, "2027-11-07T05:30:00Z"],  // 01:30 happens twice; the first
    ["2027-11-07", 600, NY, "2027-11-07T15:00:00Z"],
    ["2027-07-04", 600, PHX, "2027-07-04T17:00:00Z"],
  ])("%s minute %i in %s is %s", (day, minute, tz, iso) => {
    expect(toInstant(dayFromIso(day), minute, tz).toISOString()).toBe(at(iso).toISOString());
  });
  it("keeps 'Sunday at ten' at ten across the change", () => {
    const friday = dayFromIso("2027-03-12");
    const slot = 2 * 48 + 20;
    const when = slotToInstant(slot, friday, NY);
    expect(when.toISOString()).toBe("2027-03-14T14:00:00.000Z");
    expect(instantToSlot(when, friday, NY)).toBe(slot);
  });
  it("gives a negative slot for a match already played", () => {
    expect(instantToSlot(at("2026-12-20T15:00:00Z"), dayFromIso("2026-12-22"), NY)).toBe(-2 * 48 + 20);
  });
});
