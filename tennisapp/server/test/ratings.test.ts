import { update } from "@rally/domain/rating";
import { describe, expect, it } from "vitest";
import { harness, type Harness } from "./harness.js";

async function town(h: Harness, names: string[]) { await h.market(); return Promise.all(names.map((n) => h.player(n))); }
let k = 0;
async function result(h: Harness, a: string, b: string, winner: 0 | 1, over: Record<string, unknown> = {}) {
  const at = "2026-12-21T13:00:00Z", id = `r-${String(++k).padStart(4, "0")}`;
  await h.sql`insert into match ${h.sql({ id, market_id: "riverside", a_id: a, b_id: b, facility_id: "riverside-river", starts_at: at, minutes: 90, source: "talk", state: "confirmed", answer_by: at, origin_req_id: "t",
    created_at: at, closed_at: at, result: h.sql.json({ outcome: "completed", sets: [[6, 4]], winner }), resolution: "mutual", rating_weight: 1, ...over } as never)}`;
  return id;
}
const levels = (h: Harness) => h.sql<{ id: string; mu: number; phi: number; sigma: number; matches_counted: number }[]>`select id, mu, phi, sigma, matches_counted from player order by id`;

describe("the nightly Rating period", () => {
  it("does exactly the published sum, for both, from where they each stood before", async () => {
    const h = await harness(), [a, b, c] = await town(h, ["Ana", "Ben", "Cam"]);
    const was = new Map((await levels(h)).map((p) => [p.id, p]));
    await result(h, a!.id, b!.id, 0); await result(h, c!.id, a!.id, 0);
    expect(await h.runJob("rating_period")).toBe(3);
    const now = new Map((await levels(h)).map((p) => [p.id, p]));
    const want = update(was.get(a!.id)!, [{ opponent: was.get(b!.id)!, score: 1 }, { opponent: was.get(c!.id)!, score: 0 }]);
    expect(now.get(a!.id)!.mu).toBeCloseTo(want.mu, 12); expect(now.get(a!.id)!.phi).toBeCloseTo(want.phi, 12);
    expect(now.get(a!.id)!.matches_counted).toBe(2);
    expect(now.get(b!.id)!.mu).toBeLessThan(was.get(b!.id)!.mu); expect(now.get(c!.id)!.mu).toBeGreaterThan(was.get(c!.id)!.mu);
  });
  it("counts each result once, however often it runs", async () => {
    const h = await harness(), [a, b, idle] = await town(h, ["Ana", "Ben", "Cam"]);
    await result(h, a!.id, b!.id, 0);
    await h.runJob("rating_period"); const once = await levels(h);
    expect(await h.runJob("rating_period")).toBe(0);
    expect(await levels(h)).toEqual(once);
    expect(await h.sql`select player_id from rating_snapshot order by player_id`).toEqual([a!.id, b!.id].sort().map((player_id) => ({ player_id })));
    expect(once.find((p) => p.id === idle!.id)!.matches_counted).toBe(0);
  });
  it("ignores what never counted: no weight, no winner, still disputed", async () => {
    const h = await harness(), [a, b] = await town(h, ["Ana", "Ben"]);
    await result(h, a!.id, b!.id, 0, { rating_weight: 0 });
    await result(h, a!.id, b!.id, 0, { state: "disputed", rating_weight: null });
    await result(h, a!.id, b!.id, 0, { result: h.sql.json({ outcome: "unfinished", sets: [[3, 3]], winner: null }) });
    const was = await levels(h);
    expect(await h.runJob("rating_period")).toBe(0);
    expect((await levels(h)).map((p) => p.mu)).toEqual(was.map((p) => p.mu));
  });
  it("never edits a snapshot", async () => {
    const h = await harness(), [a, b] = await town(h, ["Ana", "Ben"]);
    await result(h, a!.id, b!.id, 0); await h.runJob("rating_period");
    const [first] = await h.sql`select * from rating_snapshot where player_id = ${a!.id}`;
    h.setTime("2026-12-23T15:00:00Z"); await result(h, b!.id, a!.id, 0); await h.runJob("rating_period");
    expect(await h.sql`select * from rating_snapshot where id = ${first!.id}`).toEqual([first]);
    expect(await h.sql`select 1 from rating_snapshot where player_id = ${a!.id}`).toHaveLength(2);
  });
  it("handles a big town well inside one run", async () => {
    const h = await harness(); await h.market();
    const [one] = [await h.player("Ana")];
    const cols = (await h.sql<{ c: string }[]>`select column_name as c from information_schema.columns where table_name = 'player' and table_schema = 'public' and is_generated = 'NEVER' and column_name not in ('id', 'auth_subject')`).map((r) => r.c);
    await h.sql`insert into player ${h.sql.unsafe(`(id, auth_subject, ${cols.join(", ")}) select 'p' || lpad(g::text, 5, '0'), 'bulk-' || g, ${cols.join(", ")} from player, generate_series(1, 10000) g where id = '${one!.id}'`)}`;
    await h.sql`insert into match (id, market_id, a_id, b_id, facility_id, starts_at, minutes, source, state, answer_by, origin_req_id, created_at, result, resolution, rating_weight)
      select 'b' || g, 'riverside', 'p' || lpad((1 + g % 10000)::text, 5, '0'), 'p' || lpad((1 + (g * 7 + 1) % 10000)::text, 5, '0'), 'riverside-river', now(), 90, 'talk', 'confirmed', now(), 't', now(), jsonb_build_object('winner', g % 2), 'mutual', 1
      from generate_series(1, 5000) g where (1 + g % 10000) <> (1 + (g * 7 + 1) % 10000)`;
    const t = Date.now(); expect(await h.runJob("rating_period")).toBeGreaterThan(5000);
    expect(Date.now() - t).toBeLessThan(15_000);
  }, 40_000);
});
