import { describe, it, expect } from "vitest";
import { assess, chanceRateAtLeast, type CommitmentEvent, type Outcome } from "../src/commitment.js";

const NOW = Date.UTC(2026, 11, 22);
const DAY = 86_400_000;
const ev = (daysAgo: number, outcome: Outcome, over: Partial<CommitmentEvent> = {}): CommitmentEvent =>
  ({ atMs: NOW - daysAgo * DAY, opponentId: `o${daysAgo}`, outcome, ...over });
const run = (n: number, step = 7) => Array.from({ length: n }, (_, i) => ev(i * step + 1, "played"));
/** All at "now", so decay is out of the picture and the published table applies exactly. */
const flat = (kept: number, missed: number) => [
  ...Array.from({ length: kept }, (_, i) => ev(0, "played", { opponentId: `k${i}` })),
  ...Array.from({ length: missed }, (_, i) => ev(0, "no_show", { opponentId: `m${i}` })),
];

/** Worked examples from research/26 §4, computed there independently of this code. */
describe("the published table", () => {
  it.each([[0, 0, 0.8, 0.59], [4, 0, 0.889, 0.832], [5, 0, 0.9, 0.866], [6, 1, 0.833, 0.678], [7, 1, 0.846, 0.725], [9, 1, 0.867, 0.802], [14, 2, 0.857, 0.794]])(
    "%i kept, %i missed", (k, m, average, sure) => {
      expect(assess(flat(k, m), NOW).expected).toBeCloseTo(average, 3);
      expect(chanceRateAtLeast(0.8, 4 + k, 1 + m)).toBeCloseTo(sure, 3);
    });
  it("earns at five clean results, not four", () => {
    expect(assess(flat(4, 0), NOW).standing).toBe("building");
    expect(assess(flat(5, 0), NOW).standing).toBe("reliable");
  });
  it("is easier to keep than to earn", () => {
    expect(assess(flat(7, 1), NOW, false).standing).toBe("building");
    expect(assess(flat(7, 1), NOW, true).standing).toBe("reliable");
    expect(assess(flat(6, 1), NOW, true).standing).toBe("building");
  });
});

describe("what counts", () => {
  it("a new player is new, and ranks at the neutral 0.80", () =>
    expect(assess([], NOW)).toMatchObject({ standing: "new", expected: 0.8, played: 0 }));
  it("telling someone late always costs less than not telling them", () => {
    const at = (o: Outcome, h?: number) => assess([...run(6), ev(1, o, h === undefined ? {} : { noticeHours: h })], NOW).expected;
    expect(at("cancelled", 12)).toBe(assess(run(6), NOW).expected);
    expect(at("cancelled", 11)).toBeGreaterThan(at("cancelled", 0.5));
    expect(at("cancelled", 0.5)).toBeGreaterThan(at("no_show"));
  });
  it("never blames a player for rain, injury, feeling unsafe, or an unproven dispute", () => {
    for (const o of ["not_their_doing", "unresolved"] as const) expect(assess([...run(5), ev(1, o)], NOW)).toEqual(assess(run(5), NOW));
  });
  it("two friends cannot farm the mark off each other", () =>
    expect(assess(Array.from({ length: 30 }, (_, i) => ev(i + 1, "played", { opponentId: "mate" })), NOW).standing).toBe("building"));
  it("a miss fades with time", () =>
    expect(assess([...run(6), ev(300, "no_show")], NOW).expected).toBeGreaterThan(assess([...run(6), ev(2, "no_show")], NOW).expected));
  it("two no-shows in a year pause a player, however good the rest; older ones do not", () => {
    expect(assess([...run(30), ev(3, "no_show"), ev(40, "no_show")], NOW).standing).toBe("paused");
    expect(assess([...run(30), ev(3, "no_show"), ev(400, "no_show")], NOW).standing).not.toBe("paused");
  });
  it("does not depend on the order events arrive in", () => {
    const e = [...run(8), ev(3, "no_show"), ev(9, "cancelled", { noticeHours: 2 })];
    expect(assess([...e].reverse(), NOW)).toEqual(assess(e, NOW));
  });
  it("refuses a cancellation with no notice recorded instead of guessing", () =>
    expect(() => assess([ev(1, "cancelled")], NOW)).toThrow(/noticeHours/));
});

describe("evidence that arrives badly", () => {
  const NOW = Date.UTC(2026, 11, 22);
  it("counts the same match once, however many times it is reported", () => {
    const e = { atMs: NOW - 864e5, matchId: "m1", opponentId: "a", outcome: "no_show" as const };
    expect(assess([e, e], NOW).own.noShows).toBe(1);
    expect(assess([e, e], NOW).standing).not.toBe("paused");
  });
  it("treats cancelling after the start as not turning up", () =>
    expect(assess([{ atMs: NOW - 864e5, opponentId: "a", outcome: "cancelled", noticeHours: -1 }], NOW).own.noShows).toBe(1));
  it("refuses a cancellation with no usable notice", () =>
    expect(() => assess([{ atMs: NOW - 864e5, opponentId: "a", outcome: "cancelled", noticeHours: NaN }], NOW)).toThrow());
});

it("the evening before, cancelling always costs less than going silent, even for a dawn match", () => {
  const NOW = Date.UTC(2026, 11, 22), at = NOW - 864e5;
  const after = (e: Partial<CommitmentEvent> & { outcome: Outcome }) => assess([{ atMs: at, opponentId: "a", ...e }], NOW).expected;
  expect(after({ outcome: "cancelled", noticeHours: 10 })).toBeGreaterThan(after({ outcome: "went_silent" }));
  expect(after({ outcome: "went_silent" })).toBeGreaterThan(after({ outcome: "no_show" }));
});
