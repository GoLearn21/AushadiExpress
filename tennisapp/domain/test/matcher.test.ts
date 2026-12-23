import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOTAL_SLOTS, dayOf, minuteOf, union, window } from "../src/availability.js";
import { maskOf, type FreeWindow } from "../src/free.js";
import { driveMinutes, run, type MarketNow, type Person } from "../src/matcher.js";
import { dayFromIso } from "../src/zone.js";

const fx = JSON.parse(readFileSync(new URL("../../fixtures/matcher/v1.json", import.meta.url), "utf8"));
const today = dayFromIso(fx.today), ALL = (1n << BigInt(TOTAL_SLOTS)) - 1n;
const SATURDAY: FreeWindow[] = [{ weekday: 6, from: 480, to: 720 }];

type Sketch = { id: string; mu: number; court?: string; phi?: number; matches?: number; standing?: "new" | "reliable"; played?: number; expected?: number; free?: FreeWindow[]; wants?: FreeWindow[]; seeks?: boolean; synthetic?: boolean; inPlay?: number; travel?: number };
function person(s: Sketch): Person {
  const free = maskOf(s.free ?? SATURDAY, today);
  return {
    id: s.id, firstName: s.id, rating: { mu: s.mu, phi: s.phi ?? 0.3, matchesCounted: s.matches ?? 10 }, courtId: s.court ?? "river", free, preferred: free,
    commitment: { standing: s.standing ?? "new", played: s.played ?? 0, expected: s.expected ?? 0.8, own: { kept: 0, counted: 0, noShows: 0, weeksPlayedOfLast8: 0 }, policyVersion: 1 },
    maxTravelMinutes: s.travel ?? 30, synthetic: s.synthetic ?? false, inPlay: s.inPlay ?? 0,
    seeking: s.seeks === false ? null : { free: s.wants ? maskOf(s.wants, today) : free, preferred: s.wants ? maskOf(s.wants, today) : free },
  };
}
const market = (people: Sketch[], over: Partial<MarketNow> = {}): MarketNow => ({
  today, nowMinute: fx.nowMinute, slotsNeeded: 3, minutes: fx.minutes, never: [], together: [],
  courts: ["river", "oak"].map((id) => ({ id, name: id, hasLights: true, playable: ALL })), people: people.map(person), ...over,
});
const pairs = (m: MarketNow) => run(m).offers.map((o) => [o.seekerId, o.candidateId]);

describe("one pass over one Market (ticket 08)", () => {
  it("makes the Offers worked out by hand", () => {
    const got = run(market(fx.people.map((p: any) => ({ ...p, free: fx.everyoneIsFree }))));
    expect(got.offers.map(({ fit: _, ...o }) => o)).toEqual(fx.offers);
    expect(got.holds).toEqual(fx.holds);
    expect(got.pairs).toBe(fx.pairs);
    expect(got.offers[0]!.fit).toEqual({ level_gap: 0.25, travel_minutes: 15, both_preferred: true, expected: 0.8, together: 0, seeker_phi: 0.3, candidate_phi: 0.3, seeker_matches: 10, candidate_matches: 10 });
  });
  it("gives the same answer whatever order people arrive in", () => {
    const people = fx.people as Sketch[];
    expect(run(market([...people].reverse()))).toEqual(run(market(people)));
  });

  it("starts a newcomer with someone a little easier, and never more than a level away", () => {
    expect(pairs(market([{ id: "new", mu: 3, matches: 0, phi: 0.9 }, { id: "easier", mu: 2.75, seeks: false }, { id: "harder", mu: 3.25, seeks: false }]))).toEqual([["new", "easier"]]);
    expect(pairs(market([{ id: "new", mu: 3, matches: 2 }, { id: "far", mu: 4.1, seeks: false }]))).toEqual([]);
  });
  it("stretches someone settled a little upward", () => {
    expect(pairs(market([{ id: "me", mu: 3, matches: 3 }, { id: "easier", mu: 2.75, seeks: false }, { id: "harder", mu: 3.25, seeks: false }]))).toEqual([["me", "harder"]]);
  });
  it("offers nobody to more than two people, counting Offers already out", () => {
    const seekers = ["a", "b", "c"].map((id): Sketch => ({ id, mu: 3, free: [], wants: SATURDAY }));
    expect(pairs(market([...seekers, { id: "star", mu: 3.25, seeks: false }]))).toEqual([["a", "star"], ["b", "star"]]);
    expect(pairs(market([...seekers, { id: "star", mu: 3.25, seeks: false, inPlay: 1 }]))).toEqual([["a", "star"]]);
  });
  it("makes one Offer between two people, not one each way", () => {
    expect(pairs(market([{ id: "a", mu: 3 }, { id: "b", mu: 3 }]))).toEqual([["a", "b"]]);
  });
  it("keeps apart people who must not or need not meet, whichever way round they are named", () => {
    expect(pairs(market([{ id: "a", mu: 3 }, { id: "b", mu: 3 }], { never: [["b", "a"]] }))).toEqual([]);
    expect(pairs(market([{ id: "a", mu: 3 }, { id: "bot", mu: 3, synthetic: true }]))).toEqual([]);
    expect(pairs(market([{ id: "a", mu: 3, travel: 10 }, { id: "b", mu: 3, court: "oak", travel: 10 }]))).toEqual([]);
  });
  it("prefers someone new over someone they keep playing", () => {
    expect(pairs(market([{ id: "me", mu: 3 }, { id: "again", mu: 3, seeks: false }, { id: "other", mu: 3, seeks: false }], { together: [["again", "me", 3]] }))).toEqual([["me", "other"]]);
  });
  it("prefers this weekend to the next when two people suit equally", () => {
    const next: FreeWindow[] = [{ date: "2027-01-02", from: 480, to: 720 }];
    expect(pairs(market([{ id: "me", mu: 3 }, { id: "later", mu: 3, free: next, seeks: false }, { id: "sooner", mu: 3, seeks: false }]))).toEqual([["me", "sooner"]]);
  });
  it("offers only times the court can be played, and leaves time to get there", () => {
    const evening: FreeWindow[] = [{ weekday: 2, from: 1080, to: 1260 }], two: Sketch[] = [{ id: "a", mu: 3, free: evening }, { id: "b", mu: 3, free: evening, seeks: false }];
    const daylight = union(Array.from({ length: 21 }, (_, d) => window(d, 450, 990)));
    expect(pairs(market(two, { courts: [{ id: "river", name: "river", hasLights: false, playable: daylight }] }))).toEqual([]);
    const slot = (nowMinute: number) => { const [o] = run(market(two, { nowMinute })).offers; return [dayOf(o!.slot), minuteOf(o!.slot)]; };
    expect(slot(450)).toEqual([0, 1080]);
    // 5:10 pm: an hour and five minutes later is 6:15, and 7 is easier to say than 6:30. At 7 there isn't a whole match left today.
    expect(slot(1030)).toEqual([0, 1140]);
    expect(slot(1140)).toEqual([7, 1080]);
  });
  it("says why in at most three plain facts from a closed list", () => {
    const [o] = run(market([{ id: "new", mu: 3, matches: 0 }, { id: "b", mu: 2.75, seeks: false, played: 12, standing: "reliable" }])).offers;
    expect(o!.reasons.map((r) => r.template)).toEqual(["both_free", "easier_start", "reliable"]);
  });
});

describe("driving between courts", () => {
  it("is a round number of minutes, five at least", () => {
    const river = { lat: 40.80, lon: -73.97 };
    // 2.3 miles straight is 3.1 by road: seven and a half minutes, and four to park.
    expect(driveMinutes(river, { lat: 40.83, lon: -73.95 })).toBe(10);
    expect(driveMinutes(river, { lat: 40.86, lon: -73.93 })).toBe(20);
    expect(driveMinutes(river, river)).toBe(5);
  });
});

describe("a Market of ten thousand", () => {
  it("finishes in seconds", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const chips: FreeWindow[] = [...[1, 2, 3, 4, 5].map((weekday) => ({ weekday, from: 1080, to: 1260 })), ...[6, 0].flatMap((weekday) => [{ weekday, from: 480, to: 720 }, { weekday, from: 720, to: 1020 }])];
    const ids = ["c0", "c1", "c2", "c3", "c4", "c5"];
    const big: MarketNow = {
      today, nowMinute: 450, slotsNeeded: 3, never: [], together: [],
      courts: ids.map((id) => ({ id, name: id, hasLights: true, playable: ALL })),
      minutes: Object.fromEntries(ids.map((a, i) => [a, Object.fromEntries(ids.map((b, j) => [b, 5 + 5 * Math.abs(i - j)]))])),
      people: Array.from({ length: 10_000 }, (_, i) => person({ id: `p${String(i).padStart(5, "0")}`, mu: 2 + next(3500) / 1000, matches: next(8), court: ids[next(6)]!, phi: 0.3 + next(6) / 10,
        // Hardly two people have exactly the same three weeks once their own matches are taken out.
        free: [chips[next(9)]!, chips[next(9)]!, chips[next(9)]!, { weekday: next(7), from: 360 + 30 * next(20), to: 990 + 30 * next(9) }] })),
    };
    const began = performance.now(), got = run(big), ms = Math.round(performance.now() - began);
    console.log(`matcher: ${big.people.length} players, ${got.pairs} pairs ranked, ${got.offers.length} offers, ${ms} ms`);
    expect(got.offers.length).toBeGreaterThan(9_000);
    expect(new Set(got.offers.map((o) => o.seekerId)).size).toBe(got.offers.length);
    expect(ms).toBeLessThan(15_000);
  }, 60_000);
});
