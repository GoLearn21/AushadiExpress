/** What a phone is given for one turn. The card is made from facts, and says only what may be shown. */
import { describe, expect, it } from "vitest";
import { union, window } from "../../src/availability.js";
import { assess, type CommitmentEvent } from "../../src/commitment.js";
import type { Player } from "../../src/match.js";
import { FRESH, greet, respond, type Facts, type Reply } from "../../src/voice/brain.js";
import { viewTurn } from "../../src/voice/view.js";

const NOW = Date.UTC(2026, 11, 22);
const record = (played: number, cancelled = 0): CommitmentEvent[] => [
  ...Array.from({ length: played }, (_, i) => ({ atMs: NOW - (i * 7 + 1) * 864e5, opponentId: `x${i}`, outcome: "played" as const })),
  ...Array.from({ length: cancelled }, (_, i) => ({ atMs: NOW - (i + 1) * 864e5, opponentId: "y", outcome: "cancelled" as const, noticeHours: 0.5 })),
];
const evenings = union(Array.from({ length: 21 }, (_, d) => window(d, 1140, 1320)));
const person = (id: string, over: Partial<Player> = {}): Player => ({ id: `id-${id}`, firstName: id, rating: { mu: 3.6, phi: 0.3, matchesCounted: 12 }, free: evenings, preferred: evenings,
  commitment: assess(record(12), NOW), travelMinutes: 12, courtId: "oak", matchesTogetherLast90Days: 0, ...over });
const facts = (over: Partial<Facts> = {}): Facts => ({
  // Tuesday 22 December 2026
  today: 20809, todayWeekday: 2, nowMinute: 600, lightAtMinute: 440, darkAtMinute: 990, maxTravelMinutes: 30, slotsNeeded: 3, driving: false, saved: [], matches: [],
  me: { rating: { mu: 3.5, phi: 0.3, matchesCounted: 8 }, free: evenings, preferred: evenings, commitment: assess(record(7, 1), NOW) },
  players: [person("Maya"), person("Priya", { commitment: assess(record(3, 3), NOW) })], courts: [{ id: "oak", name: "Oak Hill Park", hasLights: true }], ...over,
});
const see = (f: Facts, ...lines: string[]) => { let m = FRESH, r!: Reply; for (const l of lines) { r = respond(m, l, f); m = r.memory; } return viewTurn(7, lines.at(-1)!, r, f); };

describe("the card", () => {
  it("shows an offer as one person, one time and one place, with the question on two buttons", () => {
    expect(see(facts(), "find me a match tomorrow evening").card).toEqual({
      kind: "offer", title: "Maya", person: { name: "Maya", standing: "Reliable", earned: true, level: "Right around your level", photo: null },
      when: { text: "Tomorrow, 7 pm", clock: "7 pm", weekday: "Wed", day: "23", month: "Dec" }, where: "Oak Hill Park · about 10 min",
      choices: [["Ask Maya", "yes"], ["Someone else", "someone else"]], filled: true,
    });
  });
  it("never says that someone else has let people down", () => {
    const t = see(facts({ players: [person("Priya", { commitment: assess(record(3, 3), NOW) })] }), "find me a match tomorrow evening");
    expect(t.card!.person).toMatchObject({ standing: "3 matches on Rally", earned: false });
    expect(JSON.stringify(t)).not.toMatch(/miss|cancel|kept|%/i);
  });
  it("shows a Player their own misses", () => {
    expect(see(facts(), "how am I doing").card).toMatchObject({ kind: "record", bar: { counted: 8 } });
  });
  it("puts dates in weeks to come in words", () => {
    const f = facts({ matches: [{ id: "m1", opponentId: "id-Maya", slot: 11 * 48 + 38, courtId: "oak", state: "scheduled" }] });
    expect(see(f, "what's my next match").card).toMatchObject({ kind: "ticket", when: { text: "Sat next week, 7 pm", day: "2", month: "Jan" }, matchId: "m1" });
  });
});

describe("the buttons", () => {
  it("are never on screen at the wheel, and neither is a card", () => {
    expect(see(facts({ driving: true }), "find me a match tomorrow evening")).toMatchObject({ driving: true, card: null, chips: [] });
  });
  it("offer only people already dealt with when asked who to block", () => {
    const f = facts({ known: [], matches: [{ id: "m1", opponentId: "id-Priya", slot: 90, courtId: "oak", state: "scheduled" }] });
    expect(see(f, "block someone").chips.map(([l]) => l)).toEqual(["Priya", "Never mind"]);
  });
  it("start with four things to try", () => {
    const f = facts(), t = viewTurn(1, null, greet(f), f);
    expect(t.chips.map(([l]) => l)).toEqual(["Find me a match", "What's next?", "My record", "Invite a friend"]);
    expect(t.expecting).toBe("anything");
  });
});

describe("opening the app", () => {
  it("starts with someone the Matcher found, unless a person is already waiting", () => {
    const maya = person("Maya"), suggested = { player: maya, court: facts().courts[0]!, slot: 86, score: 0, levelGap: 0.1 };
    const f = facts({ suggested });
    expect(viewTurn(1, null, greet(f), f)).toMatchObject({ card: { kind: "offer", title: "Maya" }, expecting: "yes_or_no" });
    const waiting = facts({ suggested, matches: [{ id: "m1", opponentId: "id-Priya", slot: 90, courtId: "oak", state: "incoming" }] });
    expect(viewTurn(1, null, greet(waiting), waiting).card).toMatchObject({ kind: "incoming", title: "Priya" });
  });
});

describe("names", () => {
  it("mean nothing until they have been dealt with or offered", () => {
    const f = facts({ known: [] });
    expect(see(f, "is Priya reliable").say).not.toContain("Priya");
    expect(see(f, "find me a match tomorrow evening", "is Maya reliable").say).toContain("Maya");
  });
});
