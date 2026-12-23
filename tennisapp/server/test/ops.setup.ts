/** A Market of its own per test, with its Operator, so every queue holds only what the test put there. */
import { ulid } from "ulid";
import type { Answer, Harness, Person } from "./harness.js";

export const OPENED = "2026-12-22T14:58:00Z"; // two minutes before every test starts
type Over = Record<string, unknown>;

export function desk(h: Harness) {
  let n = 0;
  async function town(...names: string[]) {
    const marketId = await h.market(`m${++n}`), op = await h.operator(marketId), people: Person[] = [];
    for (const name of names) people.push(await h.player(name, { marketId }));
    // The clock is running, as it would be.
    await h.sql`insert into job_run ${h.sql({ id: ulid(), job: "ask_expiry", market_id: marketId, as_of: h.now, finished_at: h.now, changed: 0 })}`;
    return { marketId, op: { ...op, does: (path: string, body: object = {}): Promise<Answer> => op.post(`/v1/operator/${path}`, { openedAt: OPENED, ...body }) }, people: people as [Person, Person, Person, Person] };
  }
  type Town = Awaited<ReturnType<typeof town>>;
  const put = async (table: string, row: Over) => { const id = ulid(); await h.sql`insert into ${h.sql(table)} ${h.sql({ id, ...row })}`; return (row.id as string | undefined) ?? id; };
  /** Agreed, confirmed, and started two hours ago, unless told otherwise. */
  const match = (t: Town, a: Person, b: Person, over: Over = {}) => put("match", { market_id: t.marketId, a_id: a.id, b_id: b.id, facility_id: `${t.marketId}-river`, starts_at: "2026-12-22T13:00:00Z", minutes: 90, source: "talk", state: "scheduled",
    answer_by: "2026-12-21T15:00:00Z", a_confirmed_at: "2026-12-21T23:00:00Z", b_confirmed_at: "2026-12-21T23:00:00Z", origin_req_id: "r", created_at: "2026-12-20T15:00:00Z", ...over });
  const offer = (t: Town, a: Person, b: Person, over: Over = {}) => put("offer", { market_id: t.marketId, seeker_id: a.id, candidate_id: b.id, facility_id: `${t.marketId}-oak`, starts_at: "2026-12-26T15:00:00Z", minutes: 90, score: 80, policy_version: 1,
    state: "queued", answer_by: "2026-12-24T15:00:00Z", created_at: "2026-12-22T12:00:00Z", ...over });
  const free = (p: Person, since = "2026-12-10T15:00:00Z") => put("availability", { player_id: p.id, weekday: 6, from_minute: 480, to_minute: 720, created_at: since });
  /** Joined long enough ago to have had a week. */
  const settled = async (...people: Person[]) => { await h.sql`update player set created_at = '2026-12-01T15:00:00Z' where id = any(${people.map((p) => p.id)})`; };
  async function dispute(t: Town, a: Person, b: Person): Promise<string> {
    const id = await match(t, a, b);
    await a.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 4], [6, 3]] } });
    await b.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 4], [3, 6], [10, 7]] } });
    return id;
  }
  const queue = async (t: Town, id: string) => (await t.op.get("/v1/operator/today")).body.queues.find((q: { id: string }) => q.id === id);
  const minutes = (t: Town) => h.sql`select capability, cause, seconds, player_id from support_minutes where market_id = ${t.marketId} order by seconds`;
  const row = async (table: string, id: string) => (await h.sql`select * from ${h.sql(table)} where id = ${id}`)[0]!;
  return { town, put, match, offer, free, settled, dispute, queue, minutes, row };
}
/** "ok", or the name of the refusal. */
export const said = (r: Answer) => (r.status === 200 ? "ok" : r.body.error.code);
