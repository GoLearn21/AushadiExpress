/** Two people in a Market of their own, so a job in one test never touches another's matches. */
import { ulid } from "ulid";
import type { Harness, Person } from "./harness.js";

/** Times in these tests. All New York; the clock starts Tuesday 2026-12-22, 10 am. */
export const SAT_10AM = "2026-12-26T15:00:00Z", FRI_10AM = "2026-12-25T15:00:00Z", FRI_5PM = "2026-12-25T22:00:00Z", FRI_8PM = "2026-12-26T01:00:00Z";

export function scene(h: Harness) {
  let n = 0;
  async function town(...names: string[]) {
    const marketId = await h.market(`m${++n}`);
    const people: Person[] = [];
    for (const name of names) people.push(await h.player(name, { marketId }));
    return { marketId, people: people as [Person, Person, Person, Person] };
  }
  /** A match as if already there: agreed for Saturday 10 am at the river, `a` asked, unless told otherwise. */
  async function match(a: Person, b: Person, over: object = {}): Promise<string> {
    const id = ulid(), [p] = await h.sql`select market_id from player where id = ${a.id}`;
    await h.sql`insert into match ${h.sql({ id, market_id: p!.market_id, a_id: a.id, b_id: b.id, facility_id: `${p!.market_id}-river`, starts_at: SAT_10AM, minutes: 90, source: "talk",
      state: "scheduled", answer_by: "2026-12-23T15:00:00Z", origin_req_id: "test", created_at: "2026-12-22T15:00:00Z", ...over })}`;
    return id;
  }
  const photo = (...people: Person[]) => h.sql`insert into player_photo ${h.sql(people.map((p) => ({ player_id: p.id, bytes: Buffer.from([1]) })))}`;
  const row = async (id: string) => (await h.sql`select * from match where id = ${id}`)[0]!;
  const outcome = async (id: string, p: Person) => (await h.sql`select outcome, notice_hours, said_by from commitment_event where match_id = ${id} and player_id = ${p.id} and superseded_at is null`)[0];
  const told = async (p: Person) => (await h.messages(p.id)).map((m) => m.template);
  /** Asks the way the app does: someone I've played before. */
  async function asks(a: Person, b: Person, startsAt = SAT_10AM, over: object = {}) {
    const before = await match(a, b, { state: "confirmed", starts_at: "2026-12-12T15:00:00Z" });
    return a.post(`/v1/matches/${before}/again`, { startsAt, ...over });
  }
  return { town, match, photo, row, outcome, told, asks };
}
/** The status and refusal of an answer, as one thing to compare. */
export const said = (r: { status: number; body: any }) => (r.status === 200 ? "ok" : r.body.error.code);
