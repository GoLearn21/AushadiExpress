import { describe, it, expect } from "vitest";
import { union, window, slotOf } from "../../src/availability.js";
import { assess, type CommitmentEvent } from "../../src/commitment.js";
import { rank, type Player } from "../../src/match.js";
import { FRESH, greet, respond, type Facts, type Memory, type Reply } from "../../src/voice/brain.js";

const NOW = Date.UTC(2026, 11, 22);
const played = (n: number): CommitmentEvent[] => Array.from({ length: n }, (_, i) => ({ atMs: NOW - (i * 7 + 1) * 864e5, opponentId: `x${i}`, outcome: "played" }));
const everyDay = (a: number, b: number) => union(Array.from({ length: 21 }, (_, d) => window(d, a, b)));
const SAT = 4, SUN = 5; // today is Tuesday

const person = (id: string, over: Partial<Player> = {}): Player => ({
  id, firstName: id[0]!.toUpperCase() + id.slice(1), rating: { mu: 3.6, phi: 0.3, matchesCounted: 12 },
  free: window(SAT, 480, 720), preferred: window(SAT, 480, 720), commitment: assess(played(12), NOW),
  travelMinutes: 10, courtId: "piedmont", matchesTogetherLast90Days: 0, ...over,
});
const facts = (over: Partial<Facts> = {}): Facts => ({
  today: 20444, todayWeekday: 2, nowMinute: 720, lightAtMinute: 450, darkAtMinute: 1050, maxTravelMinutes: 30, slotsNeeded: 3,
  me: { rating: { mu: 3.5, phi: 0.3, matchesCounted: 8 }, free: everyDay(480, 1260), preferred: everyDay(480, 1260), commitment: assess(played(5), NOW) },
  players: [person("maya"), person("jordan", { travelMinutes: 20 })],
  driving: false, saved: [],
  courts: [{ id: "piedmont", name: "Piedmont Park", hasLights: false }, { id: "bitsy", name: "Bitsy Grant", hasLights: true }],
  matches: [], ...over,
});
function talk(f: Facts, ...lines: string[]): Reply {
  let m: Memory = FRESH; let r!: Reply;
  for (const l of lines) { r = respond(m, l, f); m = r.memory; }
  return r;
}

describe("the main conversation", () => {
  it("offers one person, with the facts, and asks", () => {
    const r = talk(facts(), "find me a match Saturday morning");
    expect(r.say).toBe("Maya, right around your level, about ten minutes away. Reliable, twelve matches. Saturday at eight in the morning, Piedmont Park. Shall I ask?");
    expect(r.effects).toEqual([]);
  });
  it("yes asks the other player and says plainly that nothing is binding yet", () => {
    const r = talk(facts(), "find me a match Saturday morning", "Yes, booted.");
    expect(r.effects).toEqual([{ do: "ask_player", playerId: "maya", slot: slotOf(SAT, 480), courtId: "piedmont" }]);
    expect(r.say).toContain("both confirm the evening before");
  });
  it("no moves to the next person, then says honestly that there is nobody left", () => {
    expect(talk(facts(), "find me a match", "no").say).toContain("Jordan");
    const r = talk(facts(), "find me a match", "no", "someone else");
    expect(r.say).toContain("everyone who fits");
    expect(r.effects).toMatchObject([{ do: "keep_looking" }]);
  });
  it("answers questions about the person without losing the offer", () => {
    const r = talk(facts(), "find me a match", "are they reliable", "how good are they", "yes");
    expect(r.effects).toMatchObject([{ do: "ask_player", playerId: "maya" }]);
  });
  it("when the time does not fit, says so and gives the closest real option", () => {
    const r = talk(facts(), "find me a match Sunday morning");
    expect(r.say).toMatch(/^Nobody fits that time\. Closest I have: Maya/);
  });
  it("yes but Sunday changes the request and commits nobody", () => {
    const f = facts({ players: [person("maya"), person("sam", { free: window(SUN, 480, 720), preferred: window(SUN, 480, 720) })] });
    const r = talk(f, "find me a match Saturday morning", "yes but can we do Sunday");
    expect(r.say).toContain("Sam"); expect(r.effects).toEqual([]);
  });
});

describe("safety", () => {
  const booked = facts({ matches: [{ id: "m1", opponentId: "maya", slot: slotOf(1, 540), courtId: "piedmont", state: "scheduled" }] });
  it("a cancel needs the word, and says what it costs first", () => {
    expect(talk(booked, "I can't make it tomorrow").say).toContain("won't count against you");
    expect(talk({ ...booked, nowMinute: 1380 }, "I can't make it tomorrow").say).toContain("counts on your record unless it's rain or an injury");
    expect(talk(booked, "I can't make it tomorrow", "yes").effects).toEqual([]);
    expect(talk(booked, "I can't make it tomorrow", "cancel it").effects).toEqual([{ do: "cancel_match", matchId: "m1" }]);
    expect(talk(booked, "I can't make it tomorrow", "keep it").effects).toEqual([]);
  });
  it("noise never causes an action from any state", () => {
    const noise = ["", "uh", "turn left ahead", "the the", "mm hmm what no idea banana"];
    const doors: string[][] = [[], ["find me a match"], ["I can't make it"], ["I'm free Tuesday after six"]];
    for (const d of doors) for (const n of noise) expect(talk(booked, ...d, n).effects.filter((e) => e.do !== "keep_looking"), `${d} -> ${n}`).toEqual([]);
  });
  it("never books over a match you already have", () => {
    const f = facts({ matches: [{ id: "m1", opponentId: "zed", slot: slotOf(SAT, 540), courtId: "piedmont", state: "scheduled" }] });
    const r = talk(f, "find me a match Saturday at nine");
    expect(r.memory.pending).toBeNull();
  });
  it("nobody's misses are ever spoken, however the question is put", () => {
    const patchy = assess([...played(4), { atMs: NOW - 864e5, opponentId: "z", outcome: "no_show" }], NOW);
    const f = facts({ players: [person("lee", { commitment: patchy })] });
    for (const q of ["are they reliable", "do they show up", "are they flaky", "tell me about them", "can I trust them"]) {
      const { say } = talk(f, "find me a match", q);
      expect(say, q).toContain("four matches on Rally");
      expect(say, q).not.toMatch(/no.show|missed|five|of |late|unreliable|percent/i);
    }
  });
  it("a new player is new, and their level is their own word until results exist", () => {
    const f = facts({ players: [person("lee", { commitment: assess([], NOW), rating: { mu: 3.5, phi: 0.6, matchesCounted: 0 } })] });
    expect(talk(f, "find me a match").say).toContain("New to Rally");
    expect(talk(f, "find me a match", "how good are they").say).toContain("says they play at");
  });
  it("says it does not know instead of making something up", () => expect(talk(facts(), "are they reliable").say).toMatch(/^I don't have that/));
});

describe("people waiting for an answer come first", () => {
  const f = facts({ matches: [
    { id: "a1", opponentId: "maya", slot: slotOf(1, 1080), courtId: "bitsy", state: "incoming" },
    { id: "a2", opponentId: "jordan", slot: slotOf(SAT, 540), courtId: "piedmont", state: "incoming" }] });
  const from = (g: Facts, ...lines: string[]) => { let m = greet(g).memory; let r!: Reply; for (const l of lines) { r = respond(m, l, g); m = r.memory; } return r; };
  it("opens with the ask", () => expect(greet(f).say).toBe("Hi. Maya wants to play tomorrow at six in the evening, Bitsy Grant. Reliable, twelve matches. Can you make it?"));
  it("yes accepts and moves to the next person waiting", () => {
    const r = from(f, "yeah sure");
    expect(r.effects).toEqual([{ do: "accept_ask", matchId: "a1" }]); expect(r.say).toContain("Jordan wants to play");
  });
  it("no declines kindly and nothing else happens", () => expect(from(f, "no").effects).toEqual([{ do: "decline_ask", matchId: "a1" }]));
  it("questions keep the ask open", () => expect(from(f, "are they reliable", "yes").effects).toEqual([{ do: "accept_ask", matchId: "a1" }]));
});

describe("driving", () => {
  const reaches = ["ask_player", "accept_ask", "decline_ask", "cancel_match", "submit_score"];
  const f = facts({ driving: true, matches: [
    { id: "m1", opponentId: "maya", slot: slotOf(1, 540), courtId: "piedmont", state: "scheduled" },
    { id: "a1", opponentId: "jordan", slot: slotOf(2, 540), courtId: "piedmont", state: "incoming" },
    { id: "m9", opponentId: "maya", slot: 1, courtId: "piedmont", state: "awaiting_score" }] });
  it("nothing said at the wheel reaches another player", () => {
    const paths = [["find me a match", "yes"], ["I can't make it", "cancel it"], ["I won six four six three", "yes"], ["invite a friend"]];
    for (const p of paths) expect(talk(f, ...p).effects.filter((e) => reaches.includes(e.do)), p.join(" > ")).toEqual([]);
    for (const a of ["yes", "no"]) expect(respond(greet(f).memory, a, f).effects.filter((e) => reaches.includes(e.do))).toEqual([]);
  });
  it("saves the yes for later", () => expect(talk({ ...f, matches: [] }, "find me a match", "yes").effects).toMatchObject([{ do: "save_for_later", item: { what: "ask" } }]));
  it("gives up politely after two misses instead of making a driver repeat themselves", () => expect(talk(f, "mm", "uh").effects).toEqual([{ do: "end" }]));
  it("never says look, tap or screen", () => {
    for (const p of [["find me a match"], ["find me a match", "yes"], ["what's my next match"], ["help"], ["I'm driving"], ["invite a friend"], ["I can't make it"], ["I'm free Saturday morning", "yes"]]) expect(talk(f, ...p).say).not.toMatch(/\b(look at|tap|screen)\b/i);
  });
  it("refuses to start a cancel at the wheel, but will say you're late", () => {
    expect(talk(f, "I can't make it", "cancel it").effects).toEqual([]);
    const today = { ...f, nowMinute: 480, matches: [{ id: "m0", opponentId: "maya", slot: slotOf(0, 540), courtId: "piedmont", state: "scheduled" as const }] };
    expect(talk(today, "I'm running ten minutes late").effects).toMatchObject([{ do: "tell_running_late", minutes: 10 }]);
  });
  it("says what is waiting once parked", () => expect(talk({ ...f, saved: [{ what: "ask", playerId: "maya", slot: slotOf(SAT, 480) }, { what: "invite" }] }, "I'm parked").say).toBe("Welcome back. Two things are saved for you to check. Ask Maya, Saturday at eight in the morning?"));
  it("is one sentence to turn on", () => expect(talk(facts(), "I'm driving").effects).toEqual([{ do: "driving", on: true }]));
});

describe("the other jobs", () => {
  it("saves availability only after reading it back", () => {
    const r = talk(facts(), "I'm free Tuesday and Thursday after six");
    expect(r.say).toBe("Got it: today and Thursday after six in the evening. Is that right?"); expect(r.effects).toEqual([]);
    expect(talk(facts(), "I'm free Tuesday and Thursday after six", "yes").effects).toMatchObject([{ do: "save_availability" }]);
  });
  it("takes a score, reads it back, and sends it as one player's word", () => {
    const f = facts({ matches: [{ id: "m9", opponentId: "maya", slot: 1, courtId: "piedmont", state: "awaiting_score" }] });
    expect(talk(f, "I lost six four six three").say).toBe("You lost to Maya, four six, three six. Right?");
    expect(talk(f, "I won six four three six ten seven", "yes").effects).toEqual([{ do: "submit_score", matchId: "m9", won: true, sets: [[6, 4], [3, 6], [10, 7]] }]);
  });
});

describe("ranking", () => {
  const ask = { asked: null, maxTravelMinutes: 30, slotsNeeded: 3, lightAtMinute: 0, darkAtMinute: 1050, nowMinute: 0 };
  const courts = new Map(facts().courts.map((c) => [c.id, c]));
  it("between equals, the one who shows up comes first and a new player beats a patchy one; paused players are not offered", () => {
    const flaky = assess([...played(6), ...[1, 2, 3, 4, 5].map((d) => ({ atMs: NOW - d * 864e5, opponentId: `f${d}`, outcome: "cancelled" as const, noticeHours: 2 }))], NOW);
    const order = rank(facts().me, [person("flaky", { commitment: flaky }), person("newbie", { commitment: assess([], NOW) }), person("solid"), person("out", { commitment: { ...assess(played(9), NOW), standing: "paused" } })], courts, ask).map((o) => o.player.id);
    expect(order).toEqual(["solid", "newbie", "flaky"]);
  });
  it("never offers an unlit court after dark, a blocked player, or a lopsided match", () => {
    const eve = window(SAT, 1080, 1260);
    expect(rank(facts().me, [person("a", { free: eve, preferred: eve })], courts, ask)).toEqual([]);
    expect(rank(facts().me, [person("a", { free: eve, preferred: eve, courtId: "bitsy" })], courts, ask)).toHaveLength(1);
    expect(rank(facts().me, [person("a", { blocked: true }), person("b", { rating: { mu: 5.8, phi: 0.2, matchesCounted: 9 } })], courts, ask)).toEqual([]);
  });
});

describe("the world moves while people talk", () => {
  const offered = () => respond(FRESH, "find me a match Saturday morning", facts()).memory;
  it("does not ask for a time that has since passed", () => {
    const at = facts({ players: [person("maya", { free: window(0, 1080, 1260), preferred: window(0, 1080, 1260) })], courts: [{ id: "piedmont", name: "Piedmont Park", hasLights: true }] });
    const m = respond(FRESH, "find me a match today", at).memory;
    expect(m.pending?.kind).toBe("offer");
    expect(respond(m, "yes", { ...at, nowMinute: 1200 }).effects.map((e) => e.do)).not.toContain("ask_player");
  });
  it("forgets yesterday's offer, because its Saturday is a different day now", () => {
    const r = respond(offered(), "yes", facts({ today: 20445, todayWeekday: 3 }));
    expect(r.effects).toEqual([]); expect(r.memory.pending).toBeNull();
  });
  it("does not ask someone blocked since", () =>
    expect(respond(offered(), "yes", facts({ players: [person("maya", { blocked: true })] })).effects.map((e) => e.do)).not.toContain("ask_player"));
  it("does not accept an ask that was withdrawn", () => {
    const f = facts({ matches: [{ id: "a", opponentId: "maya", slot: slotOf(SAT, 480), courtId: "piedmont", state: "incoming" }] });
    const r = respond(greet(f).memory, "yes", { ...f, matches: [] });
    expect(r.effects).toEqual([]); expect(r.say).toContain("has gone");
  });
  it("says when a new ask clashes with a match already booked", () => {
    const f = facts({ matches: [{ id: "a", opponentId: "maya", slot: slotOf(SAT, 480), courtId: "piedmont", state: "incoming" }, { id: "b", opponentId: "jordan", slot: slotOf(SAT, 510), courtId: "piedmont", state: "scheduled" }] });
    const r = respond(greet(f).memory, "yes", f);
    expect(r.effects).toEqual([]); expect(r.say).toContain("already play Jordan");
  });
  it("never offers a match that starts before anyone could get there", () => {
    const f = facts({ players: [person("maya", { free: window(0, 720, 840), preferred: window(0, 720, 840) })] });
    expect(respond(FRESH, "find me a match right now", f).memory.pending).toBeNull();
  });
  it("a paused player is told so and cannot ask", () => {
    const paused = assess([1, 2].map((d) => ({ atMs: NOW - d * 864e5, opponentId: `x${d}`, outcome: "no_show" as const })), NOW);
    const base = facts(); const r = talk({ ...base, me: { ...base.me, commitment: paused } }, "find me a match", "yes");
    expect(r.effects).toEqual([]);
  });
});

describe("saved at the wheel, settled when parked", () => {
  const two = facts({ driving: true, matches: [
    { id: "a", opponentId: "maya", slot: slotOf(SAT, 480), courtId: "piedmont", state: "incoming" },
    { id: "b", opponentId: "jordan", slot: slotOf(SUN, 480), courtId: "piedmont", state: "incoming" }] });
  it("reads each waiting ask once, not round and round", () => {
    const one = respond(greet(two).memory, "yes", two), next = respond(one.memory, "yes", two);
    expect(one.say).toContain("Jordan"); expect(next.say).not.toMatch(/Maya|Jordan/); expect(next.memory.pending).toBeNull();
  });
  it("keeps the whole score", () => {
    const f = facts({ driving: true, matches: [{ id: "m9", opponentId: "maya", slot: 1, courtId: "piedmont", state: "awaiting_score" }] });
    expect(talk(f, "I won six four six three", "yes").effects).toEqual([{ do: "save_for_later", item: { what: "score", matchId: "m9", won: true, sets: [[6, 4], [6, 3]] } }]);
  });
  it("sends on a yes once parked, drops on a no", () => {
    const item = { what: "ask" as const, playerId: "maya", slot: slotOf(SAT, 480) };
    const f = facts({ saved: [item] });
    expect(talk(f, "I'm parked", "yes").effects).toEqual([{ do: "drop_saved", item }, { do: "ask_player", playerId: "maya", slot: item.slot, courtId: "piedmont" }]);
    expect(talk(f, "I'm parked", "no").effects).toEqual([{ do: "drop_saved", item }]);
  });
  it.each(["ask her when I'm parked", "save it for when I'm parked", "once I'm parked"])("%s does not end driving mode", (x) =>
    expect(talk(two, x).effects.map((e) => e.do)).not.toContain("driving"));
});

describe("a later answer still belongs to the same person or day", () => {
  it("'after nine' keeps the day that was offered", () => {
    const r = talk(facts(), "find me a match Saturday morning", "yes but after nine");
    expect(r.memory.pending).toMatchObject({ kind: "offer", offer: { slot: slotOf(SAT, 540) } });
  });
  it("someone asked for by name stays when the time changes", () => {
    const f = facts({ players: [person("maya", { free: everyDay(480, 720) }), person("jordan", { free: everyDay(480, 720) })] });
    expect(talk(f, "I want to play Jordan on Saturday", "Sunday").say).toMatch(/^Jordan can play Sunday/);
  });
  it("adds a day to the times read back, or narrows them", () => {
    expect(talk(facts(), "I'm free Thursday after six", "yes and Friday too").say).toBe("Got it: Thursday after six in the evening, and Friday after six in the evening. Is that right?");
    expect(talk(facts(), "I'm free Thursday after six", "yes but only until eight").say).toBe("Got it: Thursday, six in the evening to eight in the evening. Is that right?");
  });
  it("tells anyone who asks what other players can see", () =>
    expect(talk(facts(), "can other people see my cancellations").say).toContain("Only you see misses"));
});

describe("telling someone you're late", () => {
  const f = facts({ matches: [{ id: "a", opponentId: "maya", slot: slotOf(0, 1080), courtId: "bitsy", state: "scheduled" }] });
  it.each(["is Maya running late", "I'm not running late", "will she be late", "I hope I won't be late", "she says she's running late", "if I'm running late what happens", "I don't want to be late"])("%s sends nothing", (x) =>
    expect(talk(f, x).effects).toEqual([]));
  it("sends the minutes said", () => expect(talk(f, "I'm running twenty five minutes late").effects).toEqual([{ do: "tell_running_late", matchId: "a", minutes: 25 }]));
  it("tells nobody who has not said yes yet", () =>
    expect(talk({ ...f, matches: f.matches.map((m) => ({ ...m, state: "asked" as const })) }, "I'm running ten minutes late").effects).toEqual([]));
});
