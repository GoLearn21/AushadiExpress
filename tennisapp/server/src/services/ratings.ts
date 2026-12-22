/**
 * The nightly Rating period. Reads a Market's settled results, runs one pure update for everybody at
 * once, and writes snapshots that are never edited. A result that settles late waits for the next night.
 */
import { ulid } from "ulid";
import { update, type Glicko, type PeriodResult } from "@rally/domain/rating";
import { isoDay, localNow } from "@rally/domain/zone";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";

type Result = { id: string; a_id: string; b_id: string; winner: 0 | 1 };
type Rated = Glicko & { id: string; matches_counted: number };
/** Nobody becomes less certain than a complete stranger. */
const STRANGER = 0.9, NTRP_PER_GLICKO = 173.7178 / 350;

export const ratingJobs: Job[] = [{
  name: "rating_period", every: { atLocalMinute: 3 * 60 },
  async run(ctx, market) {
    const { sql, now } = ctx, period = isoDay(localNow(now, market.timezone).today);
    const results = await sql<Result[]>`select id, a_id, b_id, (result->>'winner')::int as winner from match
      where market_id = ${market.id} and state = 'confirmed' and rating_weight > 0 and rated_period is null and result->>'winner' is not null order by id for update`;
    const ids = [...new Set(results.flatMap((r) => [r.a_id, r.b_id]))];
    const before = new Map((await sql<Rated[]>`select id, mu, phi, sigma, matches_counted from player where id = any(${ids}) order by id for update`).map((p) => [p.id, p]));

    const mine = new Map<string, PeriodResult[]>(ids.map((id) => [id, []]));
    for (const r of results) {
      mine.get(r.a_id)!.push({ opponent: before.get(r.b_id)!, score: r.winner === 0 ? 1 : 0 });
      mine.get(r.b_id)!.push({ opponent: before.get(r.a_id)!, score: r.winner === 1 ? 1 : 0 });
    }
    const after = ids.map((id) => { const p = before.get(id)!, played = mine.get(id)!; return { ...p, ...update(p, played), matches_counted: p.matches_counted + played.length }; });

    // Idle time makes a rating less certain, once a night however often this runs.
    const [already] = await sql`select 1 from job_run where job = 'rating_period' and market_id = ${market.id} and finished_at is not null and error is null and (as_of at time zone ${market.timezone})::date = ${period}::date limit 1`;
    if (!already) await sql`update player set phi = least(${STRANGER}, sqrt(phi * phi + power(sigma * ${NTRP_PER_GLICKO}, 2))) where market_id = ${market.id} and deleted_at is null and phi < ${STRANGER} and not (id = any(${ids}))`;
    if (!ids.length) return 0;

    await sql`update player p set mu = n.mu, phi = n.phi, sigma = n.sigma, matches_counted = n.matches_counted
      from jsonb_to_recordset(${sql.json(after)}) as n(id text, mu float8, phi float8, sigma float8, matches_counted int) where p.id = n.id`;
    await sql`insert into rating_snapshot (id, player_id, market_id, period, mu, phi, sigma, matches_counted, policy_version, at)
      select n.snapshot, n.id, ${market.id}, ${period}, n.mu, n.phi, n.sigma, n.matches_counted, ${ctx.policy.version}, ${now}
      from jsonb_to_recordset(${sql.json(after.map((p) => ({ ...p, snapshot: ulid() })))}) as n(snapshot text, id text, mu float8, phi float8, sigma float8, matches_counted int)`;
    await sql`update match set rated_period = ${period} where id = any(${results.map((r) => r.id)})`;
    for (const p of after) await emit(ctx, "rating_moved", { mu_from: before.get(p.id)!.mu, mu_to: p.mu, phi_to: p.phi, matches_counted: p.matches_counted }, { playerId: p.id });
    return ids.length;
  },
}];
