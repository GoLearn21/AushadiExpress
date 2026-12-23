/**
 * Hard ways people really say things, written by a reviewer who had not seen the parser.
 * Each line: situation | words | what it must be understood as | what may be sent.
 * A = nothing on the table, I = an ask from Sam, O = an offer of Maya, C = confirming a cancel,
 * S = a score read back, V = free times read back, T = a match today.
 */
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { union, window, slotOf } from "../../src/availability.js";
import { assess, type CommitmentEvent } from "../../src/commitment.js";
import type { Player } from "../../src/match.js";
import { FRESH, greet, respond, type Facts, type Match, type Memory } from "../../src/voice/brain.js";

const NOW = Date.UTC(2026, 5, 17);
const kept = (n: number): CommitmentEvent[] => Array.from({ length: n }, (_, i) => ({ atMs: NOW - (i * 8 + 3) * 864e5, opponentId: `x${i % 6}`, outcome: "played" }));
const days = Array.from({ length: 14 }, (_, d) => d);
const on = (wanted: number[], a: number, b: number) => union(days.filter((d) => wanted.includes((3 + d) % 7)).map((d) => window(d, a, b)));
const evenings = on([1, 2, 3, 4], 1080, 1320), mornings = on([0, 6], 420, 720), weekend = on([0, 6], 480, 1140);
const person = (id: string, mu: number, results: number, matches: number, free: bigint, travelMinutes: number, courtId: string): Player => ({
  id, firstName: id[0]!.toUpperCase() + id.slice(1), rating: { mu, phi: 0.2, matchesCounted: results },
  free, preferred: free, commitment: assess(kept(matches), NOW), travelMinutes, courtId, matchesTogetherLast90Days: 0,
});
const match = (id: string, opponentId: string, slot: number, state: Match["state"], courtId = "oakhill"): Match => ({ id, opponentId, slot, courtId, state });
// Wednesday, 2:10 pm.
const world = (matches: Match[]): Facts => ({
  today: 20621, todayWeekday: 3, nowMinute: 850, lightAtMinute: 450, darkAtMinute: 1050, maxTravelMinutes: 30, slotsNeeded: 3,
  me: { rating: { mu: 3.5, phi: 0.2, matchesCounted: 8 }, free: evenings | weekend, preferred: evenings | weekend, commitment: assess(kept(8), NOW) },
  driving: false, saved: [], matches,
  players: [person("maya", 3.6, 12, 14, evenings | mornings, 10, "riverside"), person("jordan", 3.4, 7, 9, evenings | weekend, 15, "oakhill"),
    person("priya", 3.8, 9, 11, mornings | on([5], 1080, 1320), 20, "riverside"), person("sam", 3.3, 4, 3, evenings | weekend, 10, "oakhill"), person("lee", 3.5, 0, 0, weekend, 25, "northside")],
  courts: [{ id: "riverside", name: "Riverside Courts", hasLights: true }, { id: "oakhill", name: "Oak Hill Park", hasLights: true }, { id: "northside", name: "Northside Park", hasLights: false }],
});
const toScore = match("last", "jordan", 0, "awaiting_score");
const after = (f: Facts, ...said: string[]): { f: Facts; m: Memory } => ({ f, m: said.reduce((m, x) => respond(m, x, f).memory, FRESH) });
const situations: Record<string, () => { f: Facts; m: Memory }> = {
  A: () => after(world([toScore])),
  I: () => { const f = world([match("ask", "sam", slotOf(2, 1080), "incoming"), toScore]); return { f, m: greet(f).memory }; },
  O: () => after(world([toScore]), "find me a match saturday morning"),
  C: () => after(world([match("sat", "jordan", slotOf(3, 540), "scheduled")]), "cancel my match"),
  S: () => after(world([toScore]), "I won six four six three"),
  V: () => after(world([toScore]), "I'm free Tuesday after six"),
  T: () => after(world([match("tonight", "maya", slotOf(0, 1080), "scheduled", "riverside")])),
};
const quiet = new Set(["keep_looking", "driving", "end"]);
const lines = readFileSync(new URL("./phrases.txt", import.meta.url), "utf8").trim().split("\n").map((l) => l.split("|") as [string, string, string, string]);

describe("how people really talk", () => {
  it.each(lines)("%s: %s", (where, words, kind, sent) => {
    const { f, m } = situations[where]!();
    const r = respond(m, words, f);
    expect({ kind: r.heardAs, sent: r.effects.map((e) => e.do).filter((d) => !quiet.has(d)).join(",") }).toEqual({ kind, sent });
  });
});
