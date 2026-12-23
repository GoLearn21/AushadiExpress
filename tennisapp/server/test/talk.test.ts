/** The conversation on real data (ticket 27). What is said, what is true afterwards, and what the phone is never given. */
import { describe, expect, it } from "vitest";
import type { Listener } from "../src/providers.js";
import { harness, type Person } from "./harness.js";

const heardBy: Array<{ hints: string[]; bytes: number }> = [];
const words = { say: "find me a match" as string | Error };
const listener = (name: string): Listener => ({ name, async hear(audio, _type, hints) {
  heardBy.push({ hints, bytes: audio.length });
  if (words.say instanceof Error && name === "first") throw words.say;
  return { text: words.say instanceof Error ? "from the second" : words.say };
} });
const h = await harness({ listeners: [listener("first"), listener("second")] });
await h.market();

/** Free every evening, seven to ten, all week. */
const freeEvenings = (p: Person) => h.sql`insert into availability ${h.sql(Array.from({ length: 7 }, (_, weekday) => ({
  id: `${p.id}-${weekday}`, player_id: p.id, weekday, from_minute: 1140, to_minute: 1320, strength: "preferred", created_at: h.now })))}`;
/** Each test gets its own neighbourhood, so nobody from another test turns up in it. */
let n = 0;
async function neighbours(...names: string[]) {
  const marketId = await h.market(`m${++n}`);
  const people = [];
  for (const name of names) { const p = await h.player(name, { marketId }); await freeEvenings(p); people.push(p); }
  return people as [Person, Person, Person];
}
async function say(p: Person, ...lines: string[]) {
  let t = (await p.post("/v1/talk/open")).body;
  for (const heard of lines) { const r = await p.post("/v1/talk/turn", { turn: t.turn, heard, typed: true }); expect(r.status, JSON.stringify(r.body)).toBe(200); t = r.body; }
  return t;
}

describe("a whole match, by voice", () => {
  it("is offered, asked, accepted, and both hear it back", async () => {
    const [ada, maya] = await neighbours("Ada", "Maya");
    const offer = await say(ada, "find me a match tomorrow evening");
    expect(offer.say).toContain("Maya, right around your level");
    expect(offer.card).toMatchObject({ kind: "offer", title: "Maya", when: { text: "Tomorrow, 7 pm" }, choices: [["Ask Maya", "yes"], ["Someone else", "someone else"]] });

    const asked = (await ada.post("/v1/talk/turn", { turn: offer.turn, heard: "yes" })).body;
    expect(asked.say).toMatch(/^Asked\. Maya/);
    expect((await h.messages(maya.id)).map((m) => m.template)).toEqual(["asked_to_play"]);

    const hi = (await maya.post("/v1/talk/open")).body;
    expect(hi.say).toContain("automated voice"); // the first time, before anything else
    const read = (await maya.post("/v1/talk/turn", { turn: hi.turn, heard: "start over" })).body;
    expect(read.card).toMatchObject({ kind: "incoming", title: "Ada" });
    const on = (await maya.post("/v1/talk/turn", { turn: read.turn, heard: "yes" })).body;
    expect(on.say).toContain("You're on with Ada");
    expect(on.card).toMatchObject({ kind: "ticket", over: "You're on with", title: "Ada" });
    expect((await say(ada, "what's my next match")).card).toMatchObject({ kind: "ticket", title: "Maya" });
  });
});

describe("what the phone is given", () => {
  it("is words, one card and buttons: nobody's misses, schedule, rate, contact details or other candidates", async () => {
    const [ada, maya] = await neighbours("Ada", "Maya", "Priya");
    const t = await say(ada, "find me a match tomorrow evening");
    expect(Object.keys(t).sort()).toEqual(["brief", "card", "chips", "driving", "end", "expecting", "heard", "invite", "saved", "say", "turn"]);
    expect(Object.keys(t.card).sort()).toEqual(["choices", "filled", "kind", "person", "title", "when", "where"]);
    expect(Object.keys(t.card.person).sort()).toEqual(["earned", "level", "name", "photo", "standing"]);
    const other = t.card.title === "Maya" ? "Priya" : "Maya";
    expect(JSON.stringify(t)).not.toContain(other);
    expect(JSON.stringify(t)).not.toContain(maya.id);
  });
  it("does not reveal who lives nearby to someone guessing first names", async () => {
    const [ada] = await neighbours("Ada", "Priya");
    for (const line of ["is Priya reliable", "how good is Priya", "when can Priya play"]) expect((await say(ada, line)).say).not.toContain("Priya");
  });
});

describe("saying it was done only when it was", () => {
  it("offers someone else when the time has just gone, and sends nothing", async () => {
    const [ada, maya, priya] = await neighbours("Ada", "Maya", "Priya");
    const offer = await say(ada, "find me a match tomorrow evening");
    const first = offer.card.title === "Maya" ? maya : priya, second = first === maya ? "Priya" : "Maya";
    await h.sql`update player set paused_at = ${h.now} where id = ${first.id}`;
    const t = (await ada.post("/v1/talk/turn", { turn: offer.turn, heard: "yes" })).body;
    expect(t.say).toMatch(/^That time has just gone\. /);
    expect(t.card.title).toBe(second);
    expect(await h.messages(first.id)).toEqual([]);
  });
  it("does not let a yes meant for one screen answer the next one", async () => {
    const [ada, maya] = await neighbours("Ada", "Maya");
    const offer = await say(ada, "find me a match tomorrow evening");
    await ada.post("/v1/talk/turn", { turn: offer.turn, heard: "how good are they" });
    const late = await ada.post("/v1/talk/turn", { turn: offer.turn, heard: "yes" });
    expect([late.status, late.body.error.code]).toEqual([409, "stale_turn"]);
    expect(late.body.error.detail).toMatchObject({ turn: offer.turn + 1, card: { title: "Maya" } });
    expect(await h.messages(maya.id)).toEqual([]);
  });
  it("asks once when the same yes arrives twice", async () => {
    const [ada, maya] = await neighbours("Ada", "Maya");
    const offer = await say(ada, "find me a match tomorrow evening");
    const [a, b] = await Promise.all([1, 2].map(() => ada.post("/v1/talk/turn", { turn: offer.turn, heard: "yes" }, "one-yes-key")));
    expect(a!.body).toEqual(b!.body);
    expect((await h.messages(maya.id)).length).toBe(1);
  });
  it("gives a phone that lost the answer the same question again", async () => {
    const [ada] = await neighbours("Ada", "Maya");
    const offer = await say(ada, "find me a match tomorrow evening");
    expect((await ada.post("/v1/talk/open")).body).toMatchObject({ turn: offer.turn, say: offer.say, card: { title: "Maya" } });
    h.setTime("2026-12-22T15:45:00Z");
    expect((await ada.post("/v1/talk/open")).body.card).toBeNull();
    h.setTime("2026-12-22T15:00:00Z");
  });
});

describe("driving", () => {
  it("only saves, then asks again once parked, with the right day even after midnight", async () => {
    const [ada, maya] = await neighbours("Ada", "Maya");
    const kept = await say(ada, "I'm driving", "find me a match Thursday evening", "yes");
    expect(kept).toMatchObject({ driving: true, card: null, saved: 1, say: "Saved. I'll have it ready when you're parked." });
    expect(await h.messages(maya.id)).toEqual([]);
    h.setTime("2026-12-23T14:00:00Z");
    const parked = await say(ada, "I'm parked");
    expect(parked.card).toMatchObject({ kind: "saved", title: "Maya", when: { text: "Tomorrow, 7 pm" } });
    const done = (await ada.post("/v1/talk/turn", { turn: parked.turn, heard: "yes" })).body;
    expect(done).toMatchObject({ saved: 0 });
    const [m] = await h.sql`select starts_at from match where b_id = ${maya.id}`;
    expect(m!.starts_at.toISOString()).toBe("2026-12-25T00:00:00.000Z"); // Thursday 7 pm in New York
    h.setTime("2026-12-22T15:00:00Z");
  });
});

describe("the rest of what you can say", () => {
  it("saves free time as a weekly rule or as one day", async () => {
    const marketId = await h.market(`m${++n}`), ada = await h.player("Ada", { marketId });
    await say(ada, "I'm free every Tuesday after six", "yes");
    await say(ada, "I'm free Saturday morning", "yes");
    const rows = await h.sql`select weekday, on_date::text, from_minute from availability where player_id = ${ada.id} order by from_minute`;
    expect(rows.map((r) => [r.weekday, r.on_date, r.from_minute])).toEqual([[null, "2026-12-26", 360], [2, null, 1080]]);
  });
  it("keeps looking, by date, when nobody fits", async () => {
    const [ada] = await neighbours("Ada");
    expect((await say(ada, "find me a match Saturday morning")).say).toContain("I'll keep looking");
    const [s] = await h.sql`select windows from search where player_id = ${ada.id}`;
    expect(s!.windows).toEqual([{ date: "2026-12-26", from: 360, to: 720 }]);
  });
  it("records what kind of thing was said, and never the words", async () => {
    const [ada] = await neighbours("Ada");
    await say(ada, "my secret is swordfish");
    expect(JSON.stringify(await h.events("turn_taken")) + JSON.stringify(h.logs)).not.toContain("swordfish");
  });
});

describe("listening (tickets 27, 33)", () => {
  const wav = (seconds: number) => {
    const b = new Uint8Array(44 + seconds * 32_000), v = new DataView(b.buffer), tag = (at: number, s: string) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
    tag(0, "RIFF"); tag(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16_000, true); v.setUint16(34, 16, true); tag(36, "data");
    return b;
  };
  const agree = (p: Person, agreed = true) => h.sql`insert into consent ${h.sql({ id: `c${++n}`, player_id: p.id, kind: "hosted_listening", version: 1, agreed, at: new Date(h.now.getTime() + n) })}`;
  const listen = (p: Person, audio: Uint8Array, type = "audio/wav") => p.upload("/v1/talk/listen", audio, type);

  it("hears nobody who hasn't agreed, or who has changed their mind", async () => {
    const [ada] = await neighbours("Ada");
    expect((await listen(ada, wav(1))).body.error.code).toBe("no_consent");
    await agree(ada); expect((await listen(ada, wav(1))).body).toEqual({ words: "find me a match" });
    await agree(ada, false); expect((await listen(ada, wav(1))).body.error.code).toBe("no_consent");
  });
  it("passes court names as hints, and keeps no sound", async () => {
    const [ada] = await neighbours("Ada"); await agree(ada);
    await listen(ada, wav(2));
    expect(heardBy.at(-1)).toMatchObject({ bytes: 64_044, hints: expect.arrayContaining(["Oak Hill Park"]) });
    const [e] = (await h.events("listened")).slice(-1);
    expect(e!.props).toMatchObject({ audio_ms: 2000, empty: false, host: "first" });
  });
  it("uses the second host when the first fails", async () => {
    const [ada] = await neighbours("Ada"); await agree(ada);
    words.say = new Error("down"); expect((await listen(ada, wav(1))).body).toEqual({ words: "from the second" });
    words.say = "Thanks for watching!"; expect((await listen(ada, wav(1))).body).toEqual({ words: null });
    words.say = "find me a match";
  });
  it("refuses long recordings and anything that isn't one", async () => {
    const [ada] = await neighbours("Ada"); await agree(ada);
    expect((await listen(ada, wav(17))).body.error.code).toBe("too_long");
    expect((await listen(ada, new TextEncoder().encode("x".repeat(100)))).body.error.code).toBe("bad_input");
    expect((await listen(ada, wav(1), "audio/mpeg")).body.error.code).toBe("bad_input");
  });
});
