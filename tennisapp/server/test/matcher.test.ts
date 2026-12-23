import { describe, expect, it } from "vitest";
import { TUESDAY, harness, type Person } from "./harness.js";

const h = await harness();
let n = 0;
type Row = { weekday?: number; on_date?: string; from: number; to: number; strength?: string };
const SAT: Row = { weekday: 6, from: 480, to: 720 };
/** Someone past their first three matches, free on Saturday mornings unless told otherwise. */
async function someone(marketId: string, name: string, over: Record<string, unknown> = {}, ...free: Row[]): Promise<Person> {
  const p = await h.player(name, { marketId });
  await h.sql`update player set ${h.sql({ mu: 3.5, phi: 0.3, matches_counted: 5, ...over } as Record<string, any>)} where id = ${p.id}`;
  await h.sql`insert into availability ${h.sql((free.length ? free : [SAT]).map((r) => ({ id: `a${++n}`, player_id: p.id, weekday: r.weekday ?? null, on_date: r.on_date ?? null, from_minute: r.from, to_minute: r.to, strength: r.strength ?? "preferred", created_at: h.now })))}`;
  return p;
}
const match = (marketId: string, a: Person, b: Person, over: Record<string, unknown>) => h.sql`insert into match ${h.sql({ id: `m${++n}`, market_id: marketId, a_id: a.id, b_id: b.id, facility_id: `${marketId}-river`, minutes: 90,
  source: "talk", state: "scheduled", answer_by: h.now, origin_req_id: "r", created_at: h.now, starts_at: h.now, ...over } as Record<string, any>)}`;
const offers = (marketId: string) => h.sql`select s.first_name as seeker, c.first_name as candidate, o.state, o.starts_at, o.facility_id from offer o join player s on s.id = o.seeker_id join player c on c.id = o.candidate_id where o.market_id = ${marketId} order by o.created_at, s.first_name`;
const made = async (marketId: string) => (await offers(marketId)).map((o) => `${o.seeker}>${o.candidate}`);
/** A Market of its own, so tests can't match each other's people. */
async function place(over: Record<string, unknown> = {}) {
  const id = await h.market(`m${++n}`);
  if (Object.keys(over).length) await h.sql`update market set ${h.sql(over as Record<string, any>)} where id = ${id}`;
  return id;
}

describe("a pass the Operator asks for (ticket 08)", () => {
  it("puts Offers in a queue, tells nobody, and can be looked up", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann"), bea = await someone(m, "Bea", { mu: 3.75, home_facility_id: `${m}-oak` });
    const { body } = await op.post("/v1/operator/pass", {});
    // Ann's best is a quarter of a level up; one Offer covers the two of them.
    expect(await offers(m)).toEqual([{ seeker: "Ann", candidate: "Bea", state: "queued", starts_at: new Date("2026-12-26T13:00:00Z"), facility_id: `${m}-oak` }]);
    expect((await op.get(`/v1/operator/pass/${body.passId}`)).body).toMatchObject({ id: body.passId, cause: "operator", phase: "done", players: 2, pairs: 2, offers: 1, error: null });
    expect([await h.messages(ann.id), await h.messages(bea.id), (await ann.get("/v1/offer")).body]).toEqual([[], [], { offer: null, waiting: 0 }]);
    const [e] = (await h.events("offer_made")).filter((x) => x.player_id === ann.id);
    // 0.35 + 0.30 + 0.15 x 2/3 + 0.12 x 0.6 + 0.08
    expect(e!.props).toMatchObject({ pass_id: body.passId, score: 9020, state: "queued", sampled: false, fit: { level_gap: 0.25, travel_minutes: 10, both_preferred: true, expected: 0.8, together: 0 } });

    const [o] = await h.sql`select id from offer where market_id = ${m}`;
    expect((await op.post("/v1/operator/offers/release", { ids: [o!.id] })).body).toEqual({ released: [o!.id] });
    expect((await op.post("/v1/operator/offers/release", { ids: [o!.id] })).body).toEqual({ released: [] });
    expect((await h.messages(ann.id)).map((x) => [x.template, x.params, x.link])).toEqual([["offer_ready", { name: "Bea", when: "Saturday, 8 am" }, "/offer"]]);
    expect((await ann.get("/v1/offer")).body.offer.person.firstName).toBe("Bea");
    expect((await h.events("offer_released")).map((x) => x.offer_id)).toEqual([o!.id]);
  });
  it("says when it failed, and leaves nothing half done", async () => {
    const m = await place(), op = await h.operator(m);
    await someone(m, "Ann"); await someone(m, "Bea");
    await h.sql`alter table hold add constraint broken check (false) not valid`;
    const { status, body } = await op.post("/v1/operator/pass", {});
    await h.sql`alter table hold drop constraint broken`;
    expect([status, await made(m)]).toEqual([200, []]);
    expect((await op.get(`/v1/operator/pass/${body.passId}`)).body).toMatchObject({ phase: "failed", offers: 0, error: expect.stringContaining("broken") });
  });
  it("is the Operator's alone, and only in their own Market", async () => {
    const m = await place(), op = await h.operator(m), other = await h.operator(await place());
    const { passId } = (await op.post("/v1/operator/pass", {})).body;
    expect((await other.get(`/v1/operator/pass/${passId}`)).body.error.code).toBe("not_found");
    expect((await (await someone(m, "Ann")).post("/v1/operator/pass", {})).body.error.code).toBe("not_operator");
  });
  it("doesn't offer two people to each other twice, whichever of them is asked", async () => {
    const m = await place(), op = await h.operator(m);
    await someone(m, "Ann"); await someone(m, "Bea");
    await op.post("/v1/operator/pass", {}); await op.post("/v1/operator/pass", {});
    expect(await made(m)).toEqual(["Ann>Bea"]);
  });
  it("never proposes again what the Operator turned down", async () => {
    const m = await place(), op = await h.operator(m);
    await someone(m, "Ann"); await someone(m, "Bea");
    await op.post("/v1/operator/pass", {});
    const [o] = await h.sql`select id from offer where market_id = ${m}`;
    expect((await op.post("/v1/operator/offers/reject", { id: o!.id })).status).toBe(200);
    expect((await op.post("/v1/operator/offers/reject", { id: o!.id })).body.error.code).toBe("already_done");
    await op.post("/v1/operator/pass", {});
    expect(await made(m)).toEqual(["Ann>Bea"]);
  });
});

describe("who is offered whom", () => {
  it("leaves out people who are paused, gone, blocked, pretend, or were turned down or asked lately", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann");
    await someone(m, "Paused", { paused_at: h.now }); await someone(m, "Gone", { deleted_at: h.now }); await someone(m, "Pretend", { synthetic: true });
    const quiet = (name: string) => someone(m, name, { mu: 3.4 });
    const [blocked, declined, asked] = [await quiet("Blocked"), await quiet("Declined"), await quiet("Asked")];
    // None of them can be paired with each other either, or this would only show that they were busy.
    for (const [a, b] of [[blocked, ann], [blocked, declined], [declined, asked], [asked, blocked]] as const) await h.sql`insert into block values (${a.id}, ${b.id}, ${h.now})`;
    await h.sql`insert into offer ${h.sql({ id: "old", market_id: m, seeker_id: declined.id, candidate_id: ann.id, facility_id: `${m}-river`, starts_at: h.now, minutes: 90, score: 1, policy_version: 1, state: "declined", answer_by: h.now, created_at: h.now, decided_at: new Date("2026-10-30T12:00:00Z") })}`;
    await match(m, asked, ann, { state: "expired", created_at: new Date("2026-12-10T12:00:00Z") });
    await op.post("/v1/operator/pass", {});
    expect(await made(m)).toEqual(["Declined>Ann"]);
    // Sixty days after the no, and two weeks after the ask, they can meet.
    h.setTime("2027-01-05T15:00:00Z");
    await op.post("/v1/operator/pass", {});
    h.setTime(TUESDAY);
    // Both would be looking slightly up at Ann, which suits them better than it suits her looking down.
    expect((await made(m)).sort()).toEqual(["Asked>Ann", "Declined>Ann", "Declined>Ann"]);
  });
  it("offers nothing to someone who already has an Offer or a match this week, but may offer them to others", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann"), bea = await someone(m, "Bea", {}, SAT, { weekday: 0, from: 480, to: 720 });
    await match(m, ann, bea, { starts_at: new Date("2026-12-26T14:00:00Z"), created_at: new Date("2026-12-01T12:00:00Z") });
    await someone(m, "Cy", {}, SAT, { weekday: 0, from: 480, to: 720 });
    await op.post("/v1/operator/pass", {});
    // Nine to half past ten and an hour either side leaves no room on Saturday, so Bea's Sunday.
    expect((await offers(m)).map((o) => [o.seeker, o.candidate, o.starts_at.toISOString()])).toEqual([["Cy", "Bea", "2026-12-27T13:00:00.000Z"]]);
    await op.post("/v1/operator/pass", {});
    expect(await made(m)).toEqual(["Cy>Bea"]);
  });
  it("gives people a day's notice", async () => {
    const m = await place(), op = await h.operator(m), tomorrowNight: Row = { on_date: "2026-12-23", from: 1080, to: 1260 };
    await someone(m, "Ann", {}, { on_date: "2026-12-22", from: 1080, to: 1260 }, tomorrowNight); await someone(m, "Bea", {}, { on_date: "2026-12-22", from: 1080, to: 1260 }, tomorrowNight);
    await op.post("/v1/operator/pass", {});
    expect((await offers(m)).map((o) => o.starts_at.toISOString())).toEqual(["2026-12-23T23:00:00.000Z"]);
  });
  it("never plays in the dark, or on a July afternoon in the South", async () => {
    const m = await place(), op = await h.operator(m), late: Row = { weekday: 6, from: 930, to: 1080 }, home_facility_id = `${m}-north`;
    await someone(m, "Ann", { home_facility_id }, late); await someone(m, "Bea", { home_facility_id }, late);
    await op.post("/v1/operator/pass", {});
    expect(await made(m)).toEqual([]);

    const south = await place({ timezone: "America/Chicago" }), sop = await h.operator(south), noon: Row = { weekday: 6, from: 720, to: 1020 };
    await h.sql`update facility set lat = 30.27, lon = -97.74 where market_id = ${south}`;
    await someone(south, "Ann", {}, noon); await someone(south, "Bea", {}, noon);
    h.setTime("2027-07-06T15:00:00Z");
    await sop.post("/v1/operator/pass", {});
    expect(await made(south)).toEqual([]);
    h.setTime("2027-10-05T15:00:00Z");
    await sop.post("/v1/operator/pass", {});
    expect((await made(south)).length).toBe(1);
    h.setTime(TUESDAY);
  });
  it("still finds someone for a person whose home court has closed", async () => {
    const m = await place(), op = await h.operator(m);
    await someone(m, "Ann", { home_facility_id: `${m}-oak` }); await someone(m, "Bea");
    await h.sql`update facility set active = false where id = ${`${m}-oak`}`;
    await op.post("/v1/operator/pass", {});
    expect((await offers(m)).map((o) => [o.seeker, o.candidate, o.facility_id])).toEqual([["Ann", "Bea", `${m}-river`]]);
  });
  it.each<[string, string, string | null]>([["the week is over", "2026-12-29T15:01:00Z", null], ["they ask us to look", "2026-12-24T15:00:00Z", "2026-12-24T14:59:00Z"]])("leaves someone alone who said not this week, until %s", async (_, then, asked) => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann");
    // Neither of them can be sent an Offer, so whatever is made is Ann's.
    for (const p of [await someone(m, "Bea"), await someone(m, "Cy")]) await h.sql`insert into rate_bucket ${h.sql({ owner: p.id, bucket: "offers", tokens: 0, at: new Date("2027-02-01T00:00:00Z") })}`;
    await op.post("/v1/operator/pass", {});
    const [o] = await h.sql`select id from offer where market_id = ${m} and seeker_id = ${ann.id}`;
    await op.post("/v1/operator/offers/release", { ids: [o!.id] });
    await ann.post(`/v1/offer/${o!.id}/decline`, { reason: "not_this_week" });
    const hers = async () => { await op.post("/v1/operator/pass", {}); return (await made(m)).filter((x) => x.startsWith("Ann")).length; };
    h.setTime("2026-12-24T14:59:00Z");
    expect(await hers()).toBe(1);
    if (asked) await h.sql`insert into search ${h.sql({ player_id: ann.id, windows: null, created_at: new Date(asked), expires_at: new Date("2027-01-10T15:00:00Z") })}`;
    h.setTime(then);
    expect(await hers()).toBe(2);
    h.setTime(TUESDAY);
  });
  it("stops when someone has had their Offers for the week", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann", {}, { on_date: "2026-12-26", from: 480, to: 720 });
    await someone(m, "Bea", { paused_at: null });
    await h.sql`insert into rate_bucket ${h.sql([ann.id].map((owner) => ({ owner, bucket: "offers", tokens: 0, at: h.now })))}`;
    await op.post("/v1/operator/pass", {});
    expect((await made(m)).filter((x) => x.startsWith("Ann"))).toEqual([]);
  });
});

describe("a Market that sends its own Offers (story 118)", () => {
  it("runs at half past seven, sends at once, tells each person once, and marks a sample for review", async () => {
    const m = await place({ auto_offers: true, review_one_in: 1 }), ann = await someone(m, "Ann");
    await someone(m, "Bea", { mu: 3.75 });
    h.setTime("2026-12-23T12:29:00Z"); await h.tick();
    expect(await made(m)).toEqual([]);
    h.setTime("2026-12-23T12:30:00Z"); await h.tick();
    h.setTime("2026-12-23T12:31:00Z"); await h.tick();
    expect(await h.sql`select state, sampled, answer_by from offer where market_id = ${m}`).toEqual([{ state: "live", sampled: true, answer_by: new Date("2026-12-25T12:30:00Z") }]);
    expect((await h.messages(ann.id)).map((x) => x.template)).toEqual(["offer_ready"]);
    expect(await h.sql`select count(*)::int as n from matcher_pass where market_id = ${m}`).toEqual([{ n: 1 }]);
    h.setTime(TUESDAY);
  });
});

describe("a pass while people are using Rally", () => {
  /** Someone is waiting for a row this test holds. */
  const waiting = async () => { while (!(await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length) await new Promise((r) => setTimeout(r, 5)); };
  it("never gets in the way of two people, or tells one about the other after a block", async () => {
    const m = await place({ auto_offers: true }), ann = await someone(m, "Ann"), bea = await someone(m, "Bea", { mu: 3.25 }), op = await h.operator(m);
    let pass!: Promise<{ body: any }>;
    // What blocking does, stopped half way.
    await h.sql.begin(async (sql) => {
      await sql`select 1 from player where id = ${ann.id} for update`;
      pass = op.post("/v1/operator/pass", {});
      await waiting();
      await sql`select 1 from player where id = ${bea.id} for update`;
      await sql`insert into block values (${bea.id}, ${ann.id}, ${h.now})`;
    });
    expect((await op.get(`/v1/operator/pass/${(await pass).body.passId}`)).body).toMatchObject({ phase: "done", error: null });
    expect(await made(m)).toEqual(["Bea>Ann"]);
    expect([await h.messages(bea.id), (await bea.get("/v1/offer")).body.offer]).toEqual([[], null]);
  });
  it("and the Operator releasing at the same moment both finish", async () => {
    const m = await place(), op = await h.operator(m), [first, ann, bea] = [await someone(m, "First"), await someone(m, "Ann"), await someone(m, "Bea")];
    await h.sql`insert into offer ${h.sql({ id: `late-${m}`, market_id: m, seeker_id: bea.id, candidate_id: ann.id, facility_id: `${m}-river`, starts_at: h.now, minutes: 90, score: 1, policy_version: 1, state: "queued", answer_by: h.now, created_at: h.now })}`;
    let pass!: Promise<{ body: any }>, release!: Promise<{ status: number }>;
    await h.sql.begin(async (sql) => {
      await sql`select 1 from player where id = ${first.id} for update`;
      pass = op.post("/v1/operator/pass", {});
      await waiting();
      release = op.post("/v1/operator/offers/release", { ids: [`late-${m}`] });
      while ((await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length < 2) await new Promise((r) => setTimeout(r, 5));
    });
    expect([(await release).status, (await op.get(`/v1/operator/pass/${(await pass).body.passId}`)).body.phase]).toEqual([200, "done"]);
  });
});

describe("The Hold (ticket 10)", () => {
  it("shows how many people there are, up to three with no names, and the real time of the next pass", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann");
    for (let i = 0; i < 13; i++) await someone(m, "Bo", { mu: 3.75, home_facility_id: `${m}-oak` });
    expect((await ann.get("/v1/hold")).body).toEqual({ looked: null, next: { startsAt: "2026-12-23T12:30:00.000Z", words: "tomorrow, 7:30 am" }, people: null, invite: false, nearFits: [] });
    await op.post("/v1/operator/pass", {});
    const { body } = await ann.get("/v1/hold"), fit = { level: "Right around your level", when: "Saturday morning", minutes: 10 };
    expect(body).toEqual({ looked: { startsAt: "2026-12-22T15:00:00.000Z", words: "today, 10 am" }, next: { startsAt: "2026-12-23T12:30:00.000Z", words: "tomorrow, 7:30 am" },
      people: { about: 15, meter: true, say: "About 15 players share your times." }, invite: false, nearFits: [fit, fit, fit] });
    await ann.post("/v1/hold/seen");
    expect((await h.events("hold_seen")).map((e) => e.props)).toEqual([{ pool: 13 }]);
  });
  it("invites someone to bring a friend when there is hardly anyone yet", async () => {
    const m = await place(), op = await h.operator(m), ann = await someone(m, "Ann");
    await op.post("/v1/operator/pass", {});
    expect((await ann.get("/v1/hold")).body).toMatchObject({ people: { about: null }, invite: true, nearFits: [] });
  });
});

describe("looking again soon", () => {
  it("within a minute of first saying when they're free, and otherwise not at all", async () => {
    const m = await place(), bea = await someone(m, "Bea"), ann = await h.player("Ann", { marketId: m });
    expect(await h.runJob("search_pass", m)).toBe(0);
    await h.sql`update player set mu = 3.25 where id = ${ann.id}`;
    await ann.post("/v1/times", { on: ["sat_morning"], flexible: false });
    h.setTime("2026-12-22T15:01:00Z");
    expect(await h.runJob("search_pass", m)).toBe(1);
    h.setTime("2026-12-22T15:02:00Z");
    expect(await h.runJob("search_pass", m)).toBe(0);
    h.setTime(TUESDAY);
    // Only Ann was looked for. Bea waits for the morning.
    expect(await made(m)).toEqual(["Ann>Bea"]);
    expect((await h.sql`select count(*)::int as n from matcher_pass where market_id = ${m}`)[0]!.n).toBe(1);
    expect((await ann.get("/v1/hold")).body.looked).not.toBeNull();
    expect((await bea.get("/v1/hold")).body.looked).toBeNull();
  });
  it("offers the time someone asked for, though they never saved it, sooner than a day if they said so", async () => {
    const m = await place(), ann = await someone(m, "Ann", {}, { weekday: 1, from: 480, to: 720 });
    await someone(m, "Bea", {}, { on_date: "2026-12-23", from: 420, to: 600 });
    await h.sql`insert into search ${h.sql({ player_id: ann.id, windows: h.sql.json([{ date: "2026-12-23", from: 420, to: 600 }]), created_at: h.now, expires_at: new Date("2026-12-23T15:00:00Z") })}`;
    expect(await h.runJob("search_pass", m)).toBe(1);
    expect((await offers(m)).map((o) => [o.seeker, o.starts_at.toISOString()])).toEqual([["Ann", "2026-12-23T12:00:00.000Z"]]);
  });
});
