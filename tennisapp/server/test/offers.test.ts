import { minuteOf, slotOf, slots, window } from "@rally/domain/availability";
import { describe, expect, it } from "vitest";
import { TUESDAY, harness, type Person } from "./harness.js";
import { DEFAULTS } from "../src/policy.js";
import { poolFor } from "../src/services/offers.js";

const h = await harness();
let n = 0;
type Over = Record<string, any>;
type Row = { weekday?: number; on_date?: string; from: number; to: number; strength?: string };
const free = (p: Person, ...rows: Row[]) => h.sql`insert into availability ${h.sql(rows.map((r) => ({ id: `a${++n}`, player_id: p.id, weekday: r.weekday ?? null, on_date: r.on_date ?? null, from_minute: r.from, to_minute: r.to, strength: r.strength ?? "preferred", created_at: h.now })))}`;
const place = () => h.market(`m${++n}`);
async function someone(m: string, name: string, over: Over = {}): Promise<Person> {
  const p = await h.player(name, { marketId: m });
  await h.sql`update player set ${h.sql({ mu: 3.5, phi: 0.3, matches_counted: 5, ...over })} where id = ${p.id}`;
  return p;
}
/** Saturday at 8, in front of them until Thursday at 9 in the evening. */
async function offer(m: string, seeker: Person, candidate: Person, over: Over = {}): Promise<string> {
  const id = `o${++n}`;
  await h.sql`insert into offer ${h.sql({ id, market_id: m, seeker_id: seeker.id, candidate_id: candidate.id, facility_id: `${m}-oak`, starts_at: new Date("2026-12-26T13:00:00Z"), minutes: 90, score: 8000, policy_version: 1,
    state: "live", answer_by: new Date("2026-12-25T02:00:00Z"), created_at: h.now,
    reasons: h.sql.json([{ template: "both_free", params: { weekday: 6, part: "morning" } }, { template: "around_level", params: {} }, { template: "minutes_apart", params: { minutes: 10 } }]), ...over })}`;
  return id;
}
const match = (m: string, a: Person, b: Person, over: Over = {}) => h.sql`insert into match ${h.sql({ id: `x${++n}`, market_id: m, a_id: a.id, b_id: b.id, facility_id: `${m}-river`, starts_at: new Date("2026-12-26T14:00:00Z"), minutes: 90,
  source: "talk", state: "scheduled", answer_by: new Date("2026-12-23T15:00:00Z"), origin_req_id: "r", created_at: h.now, ...over })}`;
const state = async (id: string) => (await h.sql`select state from offer where id = ${id}`)[0]!.state;
const lookedFor = async (p: Person) => (await h.sql`select 1 from search where player_id = ${p.id}`).length > 0;

describe("the one Offer (stories 25 to 28)", () => {
  it("is a person, a time, a court and at most three plain reasons, held until a day and an hour", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea", { mu: 3.75, email: "b@example.test", phone: "+15550100" });
    const id = await offer(m, ann, bea);
    const { body } = await ann.get("/v1/offer");
    expect(body).toEqual({ waiting: 0, offer: {
      id, again: false, say: null, person: { firstName: "Bea", standing: "New to Rally", reliable: false, level: "Right around your level", photo: null },
      when: { startsAt: "2026-12-26T13:00:00.000Z", words: "Saturday, 8 am" }, minutes: 90, court: { name: "Oak Hill Park", meetAt: "the main gate" }, minutesAway: 10,
      reasons: ["You're both free Saturday morning", "Right around your level", "About 10 minutes apart"], until: "until Thursday, 9 pm",
      declineReasons: [{ id: "bad_time", label: "That time doesn't work" }, { id: "too_far", label: "Too far" }, { id: "wrong_level", label: "Not the right level" }, { id: "not_this_week", label: "Not this week" }],
    } });
    expect((await bea.get("/v1/offer")).body).toEqual({ offer: null, waiting: 0 });
    await ann.post(`/v1/offer/${id}/seen`); await ann.post(`/v1/offer/${id}/seen`);
    expect((await h.events("reveal_reached")).map((e) => e.offer_id)).toEqual([id]);
    const next = await offer(m, bea, ann);
    await Promise.all([1, 2, 3, 4].map(() => bea.post(`/v1/offer/${next}/seen`)));
    expect((await h.events("reveal_reached")).filter((e) => e.offer_id === next).length).toBe(1);
  });
  it("belongs to one person", async () => {
    const m = await place(), [ann, bea, cy] = [await someone(m, "Ann"), await someone(m, "Bea"), await someone(m, "Cy")], id = await offer(m, ann, bea), hidden = await offer(m, cy, bea, { state: "queued" });
    for (const [p, o] of [[bea, id], [cy, id], [cy, hidden]] as const) for (const what of ["accept", "decline", "seen"]) expect((await p.post(`/v1/offer/${o}/${what}`)).body.error.code).toBe("not_found");
  });
});

describe("saying yes", () => {
  it("asks the other person, for that time and court, and ties the match to the Offer", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), id = await offer(m, ann, bea);
    const { status, body } = await ann.post(`/v1/offer/${id}/accept`, { kind: "hit" });
    expect(status).toBe(200);
    expect(await h.sql`select a_id, b_id, state, source, kind, offer_id, facility_id, starts_at from match where id = ${body.matchId}`).toEqual([
      { a_id: ann.id, b_id: bea.id, state: "asked", source: "offer", kind: "hit", offer_id: id, facility_id: `${m}-oak`, starts_at: new Date("2026-12-26T13:00:00Z") }]);
    expect((await h.messages(bea.id)).map((x) => x.template)).toEqual(["asked_to_play"]);
    expect((await h.events("offer_accepted")).filter((e) => e.offer_id === id).map((e) => e.props)).toEqual([{ score: 8000, arm: null }]);
    expect((await ann.post(`/v1/offer/${id}/accept`)).body.error.code).toBe("already_done");
    expect((await ann.get("/v1/offer")).body.offer).toBeNull();
  });
  it("has one winner when two people say yes to the same person at once, and the other is found someone else", async () => {
    const m = await place();
    await h.sql`update market set auto_offers = true where id = ${m}`;
    const [ann, bea, cy, dee] = [await someone(m, "Ann"), await someone(m, "Bea"), await someone(m, "Cy"), await someone(m, "Dee")];
    await free(ann, { weekday: 0, from: 480, to: 720 }); await free(cy, { weekday: 0, from: 480, to: 720 }); await free(dee, { weekday: 0, from: 480, to: 720 });
    const mine = await offer(m, ann, bea), theirs = await offer(m, cy, bea);
    const [a, c] = await Promise.all([ann.post(`/v1/offer/${mine}/accept`), cy.post(`/v1/offer/${theirs}/accept`)]);
    expect([a.status, c.status].sort()).toEqual([200, 409]);
    const [loser, lost, refused] = a.status === 409 ? [ann, mine, a] : [cy, theirs, c];
    expect(refused.body.error.code).toBe("offer_gone");
    expect(await h.sql`select count(*)::int as n from match where b_id = ${bea.id}`).toEqual([{ n: 1 }]);
    // Never shown again, and a minute later there is another.
    expect((await loser.get("/v1/offer")).body.offer).toBeNull();
    h.setTime("2026-12-22T15:01:00Z"); await h.tick();
    expect(await state(lost)).toBe("superseded");
    expect((await h.events("offer_lost_race")).filter((e) => e.offer_id === lost).length).toBe(1);
    expect((await loser.get("/v1/offer")).body.offer).toMatchObject({ when: { words: "Sunday, 8 am" } });
    h.setTime(TUESDAY);
  });
  it("is not open to someone who is paused, and says so", async () => {
    const m = await place(), ann = await someone(m, "Ann", { paused_at: h.now }), id = await offer(m, ann, await someone(m, "Bea"));
    expect((await ann.post(`/v1/offer/${id}/accept`)).body.error.code).toBe("paused");
  });
  it("twice at once asks once", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), id = await offer(m, ann, bea);
    const both = await Promise.all([ann.post(`/v1/offer/${id}/accept`), ann.post(`/v1/offer/${id}/accept`)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 409)!.body.error.code).toBe("already_done");
  });
});

describe("changing their mind", () => {
  it("a yes and a no at the same moment: one counts, the other is told so", async () => {
    for (let i = 0; i < 5; i++) {
      const m = await place(), ann = await someone(m, "Ann"), id = await offer(m, ann, await someone(m, "Bea"));
      const [yes, no] = await Promise.all([ann.post(`/v1/offer/${id}/accept`), ann.post(`/v1/offer/${id}/decline`), h.runJob("offer_deadline", m)]);
      expect([yes.status, no.status].sort()).toEqual([200, 409]);
      expect((await h.sql`select 1 from match where a_id = ${ann.id}`).length).toBe(yes.status === 200 ? 1 : 0);
      expect(await state(id)).toBe(yes.status === 200 ? "accepted" : "declined");
    }
  });
});

describe("saying no (stories 30, 31)", () => {
  it("costs nothing, may say why, and has the next one looked for", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), id = await offer(m, ann, bea);
    expect((await ann.post(`/v1/offer/${id}/decline`, { reason: "she_is_mean" })).body.error.code).toBe("bad_input");
    expect((await ann.post(`/v1/offer/${id}/decline`, { reason: "too_far" })).status).toBe(200);
    expect((await ann.post(`/v1/offer/${id}/decline`)).body.error.code).toBe("already_done");
    expect((await h.events("offer_declined")).filter((e) => e.offer_id === id).map((e) => e.props)).toEqual([{ reason: "too_far", score: 8000, arm: null }]);
    expect(await h.messages(bea.id)).toEqual([]);
    expect(await lookedFor(ann)).toBe(true);
    expect((await ann.get("/v1/offer")).body.offer).toBeNull();
  });
  it("to an Offer that has gone leaves a newer one to the same person alone", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), old = await offer(m, ann, bea, { state: "superseded" }), next = await offer(m, ann, bea, { starts_at: new Date("2026-12-27T13:00:00Z") });
    expect((await ann.post(`/v1/offer/${old}/decline`, { reason: "bad_time" })).body.error.code).toBe("already_done");
    expect(await state(next)).toBe("live");
  });
  it("leaves someone alone who has had enough this week", async () => {
    const m = await place(), ann = await someone(m, "Ann"), id = await offer(m, ann, await someone(m, "Bea"));
    await ann.post(`/v1/offer/${id}/decline`, { reason: "not_this_week" });
    expect(await lookedFor(ann)).toBe(false);
  });
});

describe("tell me when someone fits", () => {
  it("means any time when the time they named is no time at all", async () => {
    h.setTime("2026-12-23T01:00:00Z"); // 8 pm, so five hours from now is no longer today
    const m = await place(), ann = await someone(m, "Ann"), { body } = await ann.post("/v1/talk/open");
    expect((await ann.post("/v1/talk/turn", { turn: body.turn, heard: "find me a match in five hours" })).status).toBe(200);
    expect(await h.sql`select windows, expires_at from search where player_id = ${ann.id}`).toEqual([{ windows: null, expires_at: new Date("2027-01-13T01:00:00Z") }]);
    h.setTime(TUESDAY);
  });
});

describe("the deadline (stories 29, 88)", () => {
  it("passes quietly, asks if they're still interested for a day, and a yes still counts", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), id = await offer(m, ann, bea);
    h.setTime("2026-12-25T01:59:00Z");
    expect(await h.runJob("offer_deadline", m)).toBe(0);
    h.setTime("2026-12-25T02:00:00Z");
    expect(await h.runJob("offer_deadline", m)).toBe(1);
    expect(await h.runJob("offer_deadline", m)).toBe(0);
    expect((await h.events("offer_lapsed")).map((e) => [e.player_id, e.offer_id])).toEqual([[ann.id, id]]);
    expect((await ann.get("/v1/offer")).body.offer).toMatchObject({ id, again: true, say: "Still interested? We'll ask Bea.", until: null });
    expect((await ann.post(`/v1/offer/${id}/accept`)).status).toBe(200);
    expect((await h.sql`select offer_id from match where a_id = ${ann.id}`)[0]!.offer_id).toBe(id);
    h.setTime(TUESDAY);
  });
  it("is not brought back once a newer Offer has been answered", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), cy = await someone(m, "Cy");
    await offer(m, ann, bea, { state: "lapsed", answer_by: new Date("2026-12-22T14:00:00Z"), created_at: new Date("2026-12-20T14:00:00Z") });
    const id = await offer(m, ann, cy, { starts_at: new Date("2026-12-27T13:00:00Z") });
    expect((await ann.post(`/v1/offer/${id}/accept`)).status).toBe(200);
    expect((await ann.get("/v1/offer")).body.offer).toBeNull();
  });
  it("is over a day later", async () => {
    const m = await place(), ann = await someone(m, "Ann"), id = await offer(m, ann, await someone(m, "Bea"), { state: "lapsed", answer_by: new Date("2026-12-21T15:00:00Z") });
    expect((await ann.get("/v1/offer")).body.offer).toBeNull();
    expect((await ann.post(`/v1/offer/${id}/accept`)).body.error.code).toBe("offer_gone");
  });
});

describe("an Offer that can't happen any more", () => {
  const spoil: Array<[string, (m: string, ann: Person, bea: Person, cy: Person) => Promise<unknown>]> = [
    ["has a match then", (m, _ann, bea, cy) => match(m, cy, bea)],
    ["has asked someone else for then", (m, _ann, bea, cy) => match(m, bea, cy, { state: "asked" })],
    ["is paused", (_m, _ann, bea) => h.sql`update player set paused_at = ${h.now} where id = ${bea.id}`],
    ["is blocked", (_m, ann, bea) => h.sql`insert into block values (${bea.id}, ${ann.id}, ${h.now})`],
    ["has left", (_m, _ann, bea) => h.sql`update player set deleted_at = ${h.now} where id = ${bea.id}`],
  ];
  it.each(spoil)("because the other person %s is never shown, and nobody says why", async (_, spoiled) => {
    const m = await place(), [ann, bea, cy] = [await someone(m, "Ann"), await someone(m, "Bea"), await someone(m, "Cy")], id = await offer(m, ann, bea);
    await spoiled(m, ann, bea, cy);
    expect((await ann.get("/v1/offer")).body).toEqual({ offer: null, waiting: 0 });
    expect((await ann.post(`/v1/offer/${id}/accept`)).body.error).toEqual({ code: "offer_gone", say: "That one has just gone. Nothing you did. We're finding you another." });
    expect(await h.runJob("offer_deadline", m)).toBe(1);
    expect([await state(id), await lookedFor(ann), await h.messages(ann.id)]).toEqual(["superseded", true, []]);
  });
  it("can be rejected by the Operator while it is being let go", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann"), id = await offer(m, ann, await someone(m, "Bea"), { state: "queued" });
    let rejected!: Promise<{ status: number }>;
    // What the minute's job does, stopped half way: the person first, then the Offer.
    await h.sql.begin(async (sql) => {
      await sql`select 1 from player where id = ${ann.id} for update`;
      rejected = op.post("/v1/operator/offers/reject", { id });
      while (!(await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length) await new Promise((r) => setTimeout(r, 5));
      await sql`update offer set state = 'superseded' where id = ${id}`;
    });
    expect([(await rejected).status, await state(id)]).toEqual([409, "superseded"]);
  });
  it("is let go when the Operator is too late to send it", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann"), id = await offer(m, ann, await someone(m, "Bea"), { state: "queued", answer_by: new Date("2026-12-22T15:30:00Z") });
    expect((await op.post("/v1/operator/offers/release", { ids: [id] })).body).toEqual({ released: [] });
    expect(await state(id)).toBe("superseded");
  });
});

describe("a first Offer that is late (story 24)", () => {
  it("goes to the Operator once, a day after they said when they're free", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), cy = await someone(m, "Cy");
    await someone(m, "Never said");
    for (const p of [ann, bea, cy]) await free(p, { weekday: 6, from: 480, to: 720 });
    await offer(m, bea, cy, { state: "declined" });
    await offer(m, cy, bea, { state: "queued" });
    h.setTime("2026-12-23T14:59:00Z");
    expect(await h.runJob("first_offer_sla", m)).toBe(0);
    h.setTime("2026-12-23T15:00:00Z");
    // One Bea turned down still reached her. One waiting for approval has not reached Cy.
    expect(await h.runJob("first_offer_sla", m)).toBe(2);
    expect(await h.runJob("first_offer_sla", m)).toBe(0);
    h.setTime(TUESDAY);
    expect((await h.messages("operator")).filter((x) => x.template === "op_first_offer_overdue").map((x) => x.params.player).sort()).toEqual([ann.id, cy.id].sort());
    expect((await h.events("first_offer_overdue")).map((e) => e.props)).toEqual([{ hours: 24 }, { hours: 24 }]);
  });
});

describe("who a search can choose from (ticket 08)", () => {
  const pool = async (m: string, p: Person) => {
    const [market] = await h.sql`select * from market where id = ${m}`;
    return poolFor({ sql: h.sql, now: h.now, policy: { ...DEFAULTS, version: 1 } } as any, p.id, market as any);
  };
  it("is people near enough in level and distance, and none who are paused, gone, blocked or pretend", async () => {
    const m = await place(), ann = await someone(m, "Ann", { max_travel_minutes: 15 }), sat: Row = { weekday: 6, from: 480, to: 720 };
    const others: Array<[string, Over]> = [["Near", { mu: 3.6 }], ["Oak", { home_facility_id: `${m}-oak`, mu: 3.9 }], ["Far", { home_facility_id: `${m}-north` }], ["Strong", { mu: 5.6 }], ["Paused", { paused_at: h.now }], ["Gone", { deleted_at: h.now }], ["Pretend", { synthetic: true }]];
    const people = new Map<string, Person>();
    for (const [name, over] of others) { const p = await someone(m, name, over); people.set(name, p); await free(p, sat); }
    for (const [name, pair] of [["Blocker", (p: Person) => [p.id, ann.id]], ["Blocked", (p: Person) => [ann.id, p.id]]] as const) { const p = await someone(m, name), [x, y] = pair(p); await free(p, sat); await h.sql`insert into block values (${x!}, ${y!}, ${h.now})`; }
    await someone(m, "Silent");
    await match(m, ann, people.get("Oak")!, { state: "confirmed", starts_at: new Date("2026-12-01T15:00:00Z") });
    await match(m, people.get("Oak")!, ann, { state: "confirmed", starts_at: new Date("2026-09-01T15:00:00Z") });
    const got = await pool(m, ann);
    expect(got.players.map((p) => [p.firstName, p.courtId, p.travelMinutes, p.matchesTogetherLast90Days])).toEqual([["Near", `${m}-river`, 5, 0], ["Oak", `${m}-oak`, 10, 1]]);
    expect(got.courts.map((c) => c.hasLights)).toEqual([false, true, true]);
  });
  it("takes out times already promised, with an hour either side, and the dark", async () => {
    const m = await place(), ann = await someone(m, "Ann"), bea = await someone(m, "Bea"), cy = await someone(m, "Cy", { home_facility_id: `${m}-north` }), sat: Row = { weekday: 6, from: 480, to: 1260 };
    for (const p of [ann, bea, cy]) await free(p, sat);
    await match(m, bea, cy); // 9 to 10:30
    await match(m, bea, ann, { state: "asked", starts_at: new Date("2026-12-26T21:00:00Z") }); // Bea has asked for 4 to 5:30
    const got = await pool(m, ann), saturday = (mask: bigint) => slots(mask & window(4, 0, 1440)).map(minuteOf);
    const span = (from: number, to: number) => Array.from({ length: (to - from) / 30 }, (_, i) => from + i * 30);
    expect(saturday(got.players.find((p) => p.id === bea.id)!.free)).toEqual([...span(690, 900), ...span(1110, 1260)]);
    // An ask Ann hasn't answered promises nothing.
    expect(saturday(got.seeker.free)).toEqual(span(480, 1260));
    // Sunset at Northside on December 26 is 4:34 pm.
    expect(saturday(got.players.find((p) => p.id === cy.id)!.free)).toEqual(span(690, 990));
    expect(slotOf(4, 0)).toBe(192);
  });
});
