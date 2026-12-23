import { describe, expect, it } from "vitest";
import { harness, type Harness, type Person } from "./harness.js";

const h = await harness();
await h.market();
let k = 0;

/** A match both agreed to and confirmed, that started two hours before the test's Tuesday morning. */
async function on(h: Harness, a: Person, b: Person, over: Record<string, unknown> = {}) {
  const id = `m-${++k}`, t = "2026-12-22T13:00:00Z", c = "2026-12-21T23:00:00Z";
  await h.sql`insert into match ${h.sql({ id, market_id: "riverside", a_id: a.id, b_id: b.id, facility_id: "riverside-river", starts_at: t, minutes: 90, source: "talk", state: "scheduled",
    answer_by: c, a_confirmed_at: c, b_confirmed_at: c, origin_req_id: "test", created_at: c, ...over })}`;
  return id;
}
const pair = async () => [await h.player("Ana"), await h.player("Ben")] as const;
const won = { outcome: "completed", sets: [[6, 4], [6, 3]] }, lost = { outcome: "completed", sets: [[4, 6], [3, 6]] };
const row = async (id: string) => (await h.sql`select state, result, resolution, rating_weight from match where id = ${id}`)[0]!;
const outcomes = async (id: string) => (await h.sql`select outcome from commitment_event where match_id = ${id} and superseded_at is null`).map((r) => r.outcome);

describe("agreeing a score", () => {
  it("counts once each has said the same thing from their own side", async () => {
    const [a, b] = await pair(), id = await on(h, a, b);
    expect((await a.post(`/v1/matches/${id}/score`, { score: won, feel: "same" })).body).toEqual({ state: "awaiting_countersign" });
    expect(await row(id)).toMatchObject({ state: "awaiting_countersign", result: null });
    expect((await h.messages(b.id)).at(-1)).toMatchObject({ template: "score_to_agree", params: { name: "Ana", score: "4–6, 3–6" } });
    expect((await b.post(`/v1/matches/${id}/score`, { score: lost })).body).toEqual({ state: "confirmed" });
    expect(await row(id)).toMatchObject({ state: "confirmed", resolution: "mutual", rating_weight: 1, result: { winner: 0, sets: [[6, 4], [6, 3]] } });
    expect(await outcomes(id)).toEqual(["played", "played"]);
  });
  it("keeps sides straight when the person who was asked reports first", async () => {
    const [a, b] = await pair(), id = await on(h, a, b);
    await b.post(`/v1/matches/${id}/score`, { score: won });
    await a.post(`/v1/matches/${id}/score`, { score: lost });
    expect(await row(id)).toMatchObject({ state: "confirmed", result: { winner: 1, sets: [[4, 6], [3, 6]] } });
  });
  it("lets the opponent agree to exactly what they saw, and nothing newer", async () => {
    const [a, b] = await pair(), id = await on(h, a, b), print = async () => (await h.sql`select digest from attestation where match_id = ${id} and side = 0`)[0]!.digest;
    await a.post(`/v1/matches/${id}/score`, { score: won });
    const seen = await print();
    await a.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 4], [6, 2]] } });
    expect((await b.post(`/v1/matches/${id}/score/agree`, { seen })).body.error.code).toBe("score_changed");
    expect((await a.post(`/v1/matches/${id}/score/agree`, { seen: await print() })).body.error.code).toBe("not_your_turn");
    expect((await b.post(`/v1/matches/${id}/score/agree`, { seen: await print() })).body).toEqual({ state: "confirmed" });
    expect((await row(id)).result.sets).toEqual([[6, 4], [6, 2]]);
  });
  it("shows each of them the score from their own side", async () => {
    const [a, b] = await pair(), id = await on(h, a, b), c = await h.player("Cam");
    await a.post(`/v1/matches/${id}/score`, { score: won });
    const { body } = await b.get(`/v1/matches/${id}/score`);
    expect(body).toMatchObject({ mine: null, theirs: { words: "4–6, 3–6", report: { sets: [[4, 6], [3, 6]] } }, settled: null });
    expect((await b.post(`/v1/matches/${id}/score/agree`, { seen: body.theirs.seen })).body).toEqual({ state: "confirmed" });
    expect((await a.get(`/v1/matches/${id}/score`)).body.settled).toEqual({ words: "6–4, 6–3", won: true, how: "mutual" });
    expect((await b.get(`/v1/matches/${id}/score`)).body.settled).toEqual({ words: "4–6, 3–6", won: false, how: "mutual" });
    expect((await c.get(`/v1/matches/${id}/score`)).status).toBe(404);
  });
  it("asks again before treating a score typed the wrong way round as a disagreement", async () => {
    const [a, b] = await pair(), id = await on(h, a, b);
    await a.post(`/v1/matches/${id}/score`, { score: won });
    expect((await b.post(`/v1/matches/${id}/score`, { score: won })).body.error.code).toBe("score_reversed");
    expect((await row(id)).state).toBe("awaiting_countersign");
    expect((await b.post(`/v1/matches/${id}/score`, { score: won, sure: true })).body).toEqual({ state: "disputed" });
  });
  it("records a score once when the phone sends it twice", async () => {
    const [a, b] = await pair(), id = await on(h, a, b), key = "outbox-key-0001";
    const [x, y] = [await a.post(`/v1/matches/${id}/score`, { score: won }, key), await a.post(`/v1/matches/${id}/score`, { score: won }, key)];
    expect(y).toMatchObject({ status: 200, body: x.body });
    expect((await h.events("score_reported")).filter((e) => e.match_id === id)).toHaveLength(1);
  });
  it("settles once when both send at the same moment", async () => {
    const [a, b] = await pair(), id = await on(h, a, b);
    const r = await Promise.all([a.post(`/v1/matches/${id}/score`, { score: won }), b.post(`/v1/matches/${id}/score`, { score: lost })]);
    expect(r.map((x) => x.body.state).sort()).toEqual(["awaiting_countersign", "confirmed"]);
    expect(await outcomes(id)).toHaveLength(2);
  });
});

describe("what a score can be", () => {
  it("is refused if nobody could have played it, if it is early, or for a hit", async () => {
    const [a, b] = await pair(), id = await on(h, a, b);
    expect((await a.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 6]] } })).body.error.code).toBe("impossible_score");
    const later = await on(h, a, b, { starts_at: "2026-12-25T13:00:00Z" });
    expect((await a.post(`/v1/matches/${later}/score`, { score: won })).body.error.code).toBe("not_yet");
    const hit = await on(h, a, b, { kind: "hit" });
    expect((await a.post(`/v1/matches/${hit}/score`, { score: won })).body.error.code).toBe("no_score_needed");
    expect((await a.get(`/v1/matches/${hit}`)).body.actions).not.toContain("report_score");
  });
  it("is nobody else's business", async () => {
    const [a, b] = await pair(), id = await on(h, a, b), c = await h.player("Cam");
    expect((await c.post(`/v1/matches/${id}/score`, { score: won })).status).toBe(404);
  });
  it("moves no levels when they ran out of court, and does when someone had to stop", async () => {
    const [a, b] = await pair(), id = await on(h, a, b), two = await on(h, a, b);
    await a.post(`/v1/matches/${id}/score`, { score: { outcome: "unfinished", sets: [[6, 4], [3, 3]] } });
    await b.post(`/v1/matches/${id}/score`, { score: { outcome: "unfinished", sets: [[4, 6], [3, 3]] } });
    expect(await row(id)).toMatchObject({ state: "confirmed", rating_weight: 0, result: { winner: null } });
    await a.post(`/v1/matches/${two}/score`, { score: { outcome: "retired", sets: [[2, 3]], whoStopped: "them" } });
    await b.post(`/v1/matches/${two}/score`, { score: { outcome: "retired", sets: [[3, 2]], whoStopped: "me" } });
    expect(await row(two)).toMatchObject({ state: "confirmed", rating_weight: 1, result: { winner: 0, side: 1 } });
  });
});

describe("when they don't agree, or don't answer", () => {
  it("goes to a person with both versions kept, and counts as played for both", async () => {
    const [a, b] = await pair(), id = await on(h, a, b);
    await a.post(`/v1/matches/${id}/score`, { score: won });
    await b.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 4], [3, 6], [10, 7]] } });
    expect(await row(id)).toMatchObject({ state: "disputed", result: null });
    expect(await h.sql`select 1 from attestation where match_id = ${id}`).toHaveLength(2);
    expect((await h.messages("operator")).filter((m) => m.template === "op_dispute" && m.params.match === id)).toHaveLength(1);
    expect(await outcomes(id)).toEqual(["played", "played"]);
    expect((await a.post(`/v1/matches/${id}/score`, { score: won })).body.error.code).toBe("already_done");
  });
  it("stands seven days after we heard it, and not a minute before", async () => {
    const g = await harness(); await g.market();
    const a = await g.player("Ana"), b = await g.player("Ben"), id = await on(g, a, b);
    await a.post(`/v1/matches/${id}/score`, { score: won });
    g.setTime("2026-12-29T14:59:00Z"); expect(await g.runJob("score_auto_confirm")).toBe(0);
    g.setTime("2026-12-29T15:00:00Z"); expect(await g.runJob("score_auto_confirm")).toBe(1);
    expect((await g.sql`select state, resolution, rating_weight from match where id = ${id}`)[0]).toEqual({ state: "confirmed", resolution: "auto_confirmed", rating_weight: 1 });
    expect(await g.runJob("score_auto_confirm")).toBe(0);
  });
  it("closes a hit, and a match nobody scored, as played and unrated", async () => {
    const g = await harness(); await g.market();
    const a = await g.player("Ana"), b = await g.player("Ben"), hit = await on(g, a, b, { kind: "hit" }), id = await on(g, a, b);
    g.setTime("2027-02-01T15:00:00Z");
    expect(await g.runJob("score_auto_confirm")).toBe(2);
    expect(await g.sql`select id, state, resolution, rating_weight from match order by id`).toEqual([
      { id: hit, state: "confirmed", resolution: "mutual", rating_weight: 0 }, { id, state: "confirmed", resolution: "voided", rating_weight: 0 }]);
  });
});
