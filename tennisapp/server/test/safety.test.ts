/** Blocking and reporting (ticket 18): silent, at once, for good, and read by a person. */
import { describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { harness, type Person } from "./harness.js";

const h = await harness();
let n = 0;
/** Each test gets its own Market, so who is left to play is never a surprise. */
async function neighbours(...names: string[]) {
  const marketId = await h.market(`m${++n}`);
  const people: Person[] = [];
  for (const name of names) people.push(await h.player(name, { marketId }));
  return { marketId, people: people as [Person, Person, Person, Person, Person] };
}
const match = async (marketId: string, a: Person, b: Person, over: object = {}) => {
  const id = ulid();
  await h.sql`insert into match ${h.sql({ id, market_id: marketId, a_id: a.id, b_id: b.id, facility_id: `${marketId}-river`,
    starts_at: "2026-12-26T15:00:00Z", minutes: 90, source: "talk", state: "scheduled", answer_by: "2026-12-23T15:00:00Z", origin_req_id: "r", created_at: "2026-12-22T15:00:00Z", ...over })}`;
  return id;
};
const offer = async (marketId: string, seeker: Person, candidate: Person, over: object = {}) => {
  const id = ulid();
  await h.sql`insert into offer ${h.sql({ id, market_id: marketId, seeker_id: seeker.id, candidate_id: candidate.id, facility_id: `${marketId}-river`,
    starts_at: "2026-12-26T15:00:00Z", minutes: 90, score: 80, policy_version: 1, state: "live", answer_by: "2026-12-24T15:00:00Z", created_at: "2026-12-22T15:00:00Z", ...over })}`;
  return id;
};
const played = { state: "confirmed", starts_at: "2026-12-19T15:00:00Z" };
const blocks = (p: Person) => h.sql`select blocker_id, blocked_id from block where ${p.id} in (blocker_id, blocked_id)`;
const operatorSaw = async (template: string, p: { id: string }) => (await h.messages("operator")).filter((m) => m.template === template && JSON.stringify(m).includes(p.id));

describe("blocking (story 75)", () => {
  it("ends every ask and Offer both ways, and hands back a match already agreed to keep or call off", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const soon = await match(marketId, ada, bo), asked = await match(marketId, bo, ada, { state: "asked", starts_at: "2026-12-27T15:00:00Z" });
    const live = await offer(marketId, bo, ada), queued = await offer(marketId, ada, bo, { state: "queued" });
    expect((await ada.post("/v1/people/block", { matchId: asked })).body).toEqual({ stillOn: { matchId: soon, startsAt: "2026-12-26T15:00:00.000Z", words: "Saturday, 10 am" } });
    expect((await h.sql`select state from match where id = ${asked}`)[0]!.state).toBe("expired");
    expect(await h.sql`select state from offer where id in (${live}, ${queued})`).toEqual([{ state: "superseded" }, { state: "superseded" }]);
    expect(await h.sql`select outcome from commitment_event where match_id in (${soon}, ${asked})`).toHaveLength(0);
    expect(await blocks(ada)).toEqual([{ blocker_id: ada.id, blocked_id: bo.id }]);
  });
  it("wins or loses cleanly against a yes at the same moment", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const matchId = await match(marketId, ada, bo, { state: "asked" });
    const [blocked, yes] = await Promise.all([ada.post("/v1/people/block", { matchId }), bo.post(`/v1/matches/${matchId}/accept`)]);
    const [{ state }] = await h.sql`select state from match where id = ${matchId}` as unknown as [{ state: string }];
    expect(blocked.status).toBe(200);
    // Whoever was first: an ended ask and a refusal, or an agreed match that Ada is told about.
    expect([yes.status < 300, state, blocked.body.stillOn?.matchId ?? null]).toEqual(yes.status < 300 ? [true, "scheduled", matchId] : [false, "expired", null]);
    expect(yes.status).toBeLessThan(500);
    expect((await h.sql`select 1 from block where blocker_id = ${ada.id}`)).toHaveLength(1);
  });
  it("never says why to the other person", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const matchId = await match(marketId, ada, bo), before = (await bo.get(`/v1/matches/${matchId}`)).body;
    await ada.post("/v1/people/block", { matchId });
    expect((await bo.get(`/v1/matches/${matchId}`)).body).toEqual(before);
    const told = JSON.stringify([await h.messages(bo.id), (await bo.get("/v1/me")).body, (await bo.get("/v1/me/export")).body.activity]);
    expect(told).not.toMatch(/block|report|safe/i);
  });
  it("is the same however many times, and whoever goes first", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const matchId = await match(marketId, ada, bo);
    const all = await Promise.all([ada.post("/v1/people/block", { matchId }), bo.post("/v1/people/block", { matchId }), ada.post("/v1/people/block", { matchId })]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await blocks(ada)).toHaveLength(2);
    expect((await h.events("blocked")).filter((e) => [ada.id, bo.id].includes(e.player_id!))).toHaveLength(2);
  });
  it("works from an Offer, but only for the person it was made to", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const offerId = await offer(marketId, ada, bo), unseen = await offer(marketId, bo, ada, { state: "queued" });
    for (const id of [offerId, unseen]) expect((await bo.post("/v1/people/block", { offerId: id })).status).toBe(404);
    expect((await ada.post("/v1/people/block", { offerId })).status).toBe(200);
  });
  it("takes a match or an Offer they are part of, never just an id", async () => {
    const { marketId, people: [ada, bo, cy] } = await neighbours("Ada", "Bo", "Cy");
    const theirs = await match(marketId, bo, cy);
    expect((await ada.post("/v1/people/block", { matchId: theirs })).status).toBe(404);
    for (const body of [{}, { playerId: bo.id }, { matchId: theirs, offerId: theirs }]) expect((await ada.post("/v1/people/block", body)).body.error.code).toBe("bad_input");
    expect(await blocks(bo)).toEqual([]);
  });
});

describe("a Player blocked out of a small Market (story 78)", () => {
  it("goes to the Operator, once a week, and the Player is never told", async () => {
    const { marketId, people: [ada, bo, cy, di, eve] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const blocksAda = async (p: Person) => p.post("/v1/people/block", { matchId: await match(marketId, p, ada, played) });
    await blocksAda(bo); // three left for each of them
    expect(await operatorSaw("op_starved", ada)).toEqual([]);
    await blocksAda(cy); // two left for Ada, three for Cy
    expect(await operatorSaw("op_starved", ada)).toHaveLength(1);
    expect(await operatorSaw("op_starved", cy)).toEqual([]);
    await blocksAda(di);
    expect(await operatorSaw("op_starved", ada)).toHaveLength(1);
    h.setTime("2026-12-29T15:00:01Z");
    await blocksAda(eve);
    expect(await operatorSaw("op_starved", ada)).toHaveLength(2);
    h.setTime("2026-12-22T15:00:00Z");
    expect((await h.events("starved_by_blocks")).filter((e) => e.player_id === ada.id)).toHaveLength(2);
    expect(await h.messages(ada.id)).toEqual([]);
    expect(JSON.stringify((await ada.get("/v1/me/export")).body)).not.toContain("starved");
  });
});

describe("losing an Offer to a block", () => {
  it("has us look for someone else within a minute, and doesn't count people we made up", async () => {
    const { marketId, people: [ada, bo, cy,, eve] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    await h.sql`update player set synthetic = true where id = ${eve.id}`;
    for (const p of [ada, cy]) await h.sql`insert into availability ${h.sql({ id: ulid(), player_id: p.id, weekday: 6, from_minute: 540, to_minute: 720, created_at: "2026-12-22T15:00:00Z" })}`;
    await offer(marketId, ada, bo);
    await bo.post("/v1/people/block", { matchId: await match(marketId, ada, bo, played) });
    await h.runJob("search_pass", marketId);
    expect(await h.sql`select candidate_id, state from offer where seeker_id = ${ada.id} order by created_at, id`).toEqual([{ candidate_id: bo.id, state: "superseded" }, { candidate_id: cy.id, state: "queued" }]);
    // Three left for Ada, but one of them isn't real.
    expect(await operatorSaw("op_starved", ada)).toHaveLength(1);
  });
});

describe("reporting (stories 76, 114)", () => {
  const reports = (a: Person) => h.sql`select category, severity, due_at, state from report where reporter_id = ${a.id}`;
  it.each([
    ["in_danger", "page_now", "2026-12-22T16:00:00Z", "an hour"], ["threatened", "page_now", "2026-12-22T16:00:00Z", "an hour"],
    ["harassed", "same_day", "2026-12-23T15:00:00Z", "24 hours"], ["not_who_they_said", "same_day", "2026-12-23T15:00:00Z", "24 hours"],
    ["unsafe_play", "normal", "2026-12-24T15:00:00Z", "48 hours"], ["other", "normal", "2026-12-24T15:00:00Z", "48 hours"],
  ])("%s is %s: they stop meeting now, and a person reads it in time", async (category, severity, due, within) => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const r = await ada.post("/v1/people/report", { matchId: await match(marketId, ada, bo, played), category });
    expect(r.status).toBe(200);
    expect(r.body.say).toContain(`A person at Rally will read this within ${within}.`);
    expect(r.body.call).toBe(category === "in_danger" ? "911" : null);
    expect(r.body.say.includes("call 911 now")).toBe(category === "in_danger");
    expect(await reports(ada)).toEqual([{ category, severity, due_at: new Date(due), state: "open" }]);
    expect(await blocks(ada)).toHaveLength(1);
    const [{ id }] = await h.sql`select id from report where reporter_id = ${ada.id}` as unknown as [{ id: string }];
    expect(await operatorSaw("op_report", { id })).toMatchObject([{ urgent: severity === "page_now", params: { severity, category } }]);
    expect(await h.messages(bo.id)).toEqual([]);
  });
  it("said again is the same report, which can only become more serious", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const matchId = await match(marketId, ada, bo, played);
    const tell = (category: string) => ada.post("/v1/people/report", { matchId, category });
    await tell("harassed");
    await tell("other");
    expect(await reports(ada)).toMatchObject([{ category: "harassed", severity: "same_day" }]);
    await Promise.all([tell("in_danger"), tell("in_danger")]);
    expect(await reports(ada)).toMatchObject([{ category: "in_danger", severity: "page_now", due_at: new Date("2026-12-22T16:00:00Z") }]);
    const [{ id }] = await h.sql`select id from report where reporter_id = ${ada.id}` as unknown as [{ id: string }];
    expect((await operatorSaw("op_report", { id })).map((m) => m.urgent)).toEqual([false, true]);
  });
  it("has a daily limit, except for danger", async () => {
    const { marketId, people: [ada, bo] } = await neighbours("Ada", "Bo", "Cy", "Di", "Eve");
    const matchId = await match(marketId, ada, bo, played);
    const tell = (category: string) => ada.post("/v1/people/report", { matchId, category });
    for (let i = 0; i < 5; i++) expect((await tell("other")).status).toBe(200);
    expect((await tell("threatened")).body.error.code).toBe("too_often");
    expect((await tell("in_danger")).body.call).toBe("911");
  });
  it("is only about someone they were matched with or offered", async () => {
    const { marketId, people: [ada, bo, cy] } = await neighbours("Ada", "Bo", "Cy");
    expect((await ada.post("/v1/people/report", { matchId: await match(marketId, bo, cy), category: "in_danger" })).status).toBe(404);
    expect((await h.sql`select 1 from report where accused_id in (${bo.id}, ${cy.id})`)).toHaveLength(0);
  });
});
