import { z } from "zod";
import { capability, market } from "../capability.js";
import { jobs, runJob, tick } from "../jobs.js";
import { refuse } from "../refusal.js";

export default [
  // Vercel Cron sends a GET with the shared secret. It changes things, so it manages its own transactions.
  capability({ name: "tick", method: "GET", path: "/v1/clock/tick", who: "clock", screen: "none", input: z.object({}), changes: false,
    run: async (ctx) => ({ ran: await tick({ ...ctx, sql: ctx.deps.dbWrite }) }) }),
  capability({ name: "run_job", method: "POST", path: "/v1/clock/run", who: "clock", screen: "none", changes: false,
    input: z.object({ job: z.string(), marketId: z.string() }),
    run: async (ctx, { job: name, marketId }) => {
      const job = jobs().find((j) => j.name === name);
      return job ? runJob(ctx, job, await market(ctx.sql, marketId)) : refuse("not_found");
    } }),
];
