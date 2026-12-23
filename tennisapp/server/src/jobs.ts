/**
 * Everything that happens because time passed. Each job is a function of a moment and a Market, so a
 * test can run it for any moment and nothing ever waits. One scheduler calls `tick` every minute;
 * jobs are safe to run twice or late (ADR-039).
 */
import { localNow } from "@rally/domain/zone";
import { ulid } from "ulid";
import type { Ctx, Market } from "./capability.js";
import { notify } from "./notify.js";
import { matchJobs } from "./services/matches.js";
import { messageJobs } from "./services/messages.js";
import { offerJobs } from "./services/offers.js";
import { availabilityJobs } from "./services/availability.js";
import { opsJobs } from "./services/ops.js";
import { ratingJobs } from "./services/ratings.js";
import { safetyJobs } from "./services/safety.js";
import { scoreJobs } from "./services/scores.js";

export type Job = {
  name: string;
  /** Every tick, or once a day at a local minute. */
  every: "minute" | { atLocalMinute: number };
  /** Talks to a provider, so it gets the pool and no transaction, and must claim its own work. */
  outside?: true;
  /** Returns how many rows it changed. */
  run(ctx: Ctx & { marketId: string }, market: Market): Promise<number>;
};
export const jobs = (): Job[] => [offerJobs, matchJobs, scoreJobs, ratingJobs, availabilityJobs, opsJobs, safetyJobs, messageJobs].flat();

/** One job, one Market, one moment, in its own transaction. A failure is recorded and stops nothing else. */
export async function runJob(base: Ctx, job: Job, market: Market): Promise<{ changed: number | null; error: string | null }> {
  const id = ulid(), { dbWrite } = base.deps;
  await dbWrite`insert into job_run ${dbWrite({ id, job: job.name, market_id: market.id, as_of: base.now })}`;
  try {
    const run = (sql: Ctx["sql"]) => job.run({ ...base, sql, marketId: market.id, source: "clock" }, market);
    const changed = job.outside ? await run(dbWrite) : await dbWrite.begin(async (sql) => {
      // Two schedulers at once: the second finds nothing to do rather than doing it twice.
      await sql`select pg_advisory_xact_lock(hashtext(${`${job.name}:${market.id}`}))`;
      return run(sql);
    });
    await dbWrite`update job_run set finished_at = clock_timestamp(), changed = ${changed} where id = ${id}`;
    return { changed, error: null };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await dbWrite`update job_run set finished_at = clock_timestamp(), error = ${error} where id = ${id}`;
    base.deps.log({ level: "error", req_id: base.reqId, job: job.name, market_id: market.id, message: error, stack: e instanceof Error ? e.stack : undefined });
    await notify({ ...base, sql: dbWrite, marketId: market.id }, { to: "operator", template: "op_job_failed", params: { job: job.name, error: error.slice(0, 120) }, link: "/operator",
      urgent: true, once: `job-failed:${job.name}:${market.id}:${base.now.toISOString().slice(0, 13)}` });
    return { changed: null, error };
  }
}

export async function tick(ctx: Ctx): Promise<Array<{ job: string; market: string; changed: number | null; error: string | null }>> {
  const markets = await ctx.sql<Market[]>`select id, name, timezone, auto_offers, review_one_in, synthetic from market order by id`;
  const out = [];
  for (const market of markets) {
    const { minute } = localNow(ctx.now, market.timezone);
    for (const job of jobs()) {
      if (job.every !== "minute") {
        // Due once its minute has passed today, unless it already succeeded today: a late tick still runs it.
        if (minute < job.every.atLocalMinute) continue;
        const [last] = await ctx.sql<{ as_of: Date }[]>`select as_of from job_run where job = ${job.name} and market_id = ${market.id} and error is null and finished_at is not null order by as_of desc limit 1`;
        if (last && localNow(last.as_of, market.timezone).today === localNow(ctx.now, market.timezone).today && localNow(last.as_of, market.timezone).minute >= job.every.atLocalMinute) continue;
      }
      out.push({ job: job.name, market: market.id, ...(await runJob(ctx, job, market)) });
    }
  }
  if (out.every((o) => o.error === null)) await ctx.deps.providers.heartbeat?.();
  return out;
}
