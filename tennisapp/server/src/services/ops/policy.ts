/** The numbers the product runs on. Every change is a new row, so what was live at any moment can be read back. */
import type { Ctx, OperatorCtx } from "../../capability.js";
import { emit } from "../../events.js";
import { DEFAULTS, policyFaults, withDefaults, type PolicyDoc } from "../../policy.js";
import { refuse } from "../../refusal.js";
import { when } from "./say.js";
import type { Done } from "./actions.js";

type Row = { version: number; effective_from: Date; doc: object; published_by: string };
export type PolicyView = {
  /** Live now, and everything it sets. */
  version: number; live: PolicyDoc;
  defaults: PolicyDoc;
  /** Newest first. The first one's `version` is what a change has to be based on. `doc` is only what differs from the defaults. */
  versions: Array<{ version: number; from: string; state: "now" | "later" | "before"; by: "you" | "another Operator" | "Rally"; doc: object }>;
};
export async function getPolicy(ctx: OperatorCtx): Promise<PolicyView> {
  const rows = await ctx.sql<Row[]>`select version, effective_from, doc, published_by from policy order by version desc limit 50`;
  const live = rows.find((r) => r.effective_from <= ctx.now), { version, ...doc } = withDefaults(live?.version ?? 0, live?.doc);
  return { version, live: doc, defaults: DEFAULTS, versions: rows.map((r) => ({
    version: r.version, from: r.published_by === "build" ? "the start" : when(r.effective_from, ctx.now, ctx.market.timezone), state: r.version === version ? "now" : r.version > version ? "later" : "before",
    by: r.published_by === ctx.operator ? "you" : r.published_by === "build" ? "Rally" : "another Operator", doc: r.doc })) };
}

/** Changes are made one at a time, each by someone who had seen the last. */
async function add(ctx: OperatorCtx, basedOn: number, from: Date, doc: object, rollbackOf: number | null): Promise<Done> {
  const [{ latest }] = await ctx.sql<[{ latest: number }]>`select max(version)::int as latest from policy`;
  if (latest !== basedOn) refuse("policy_changed", { latest });
  const version = latest + 1;
  await ctx.sql`insert into policy ${ctx.sql({ version, effective_from: from, doc: ctx.sql.json(doc as never), published_by: ctx.operator, created_at: ctx.now })}`;
  await emit(ctx, "policy_published", { version, rollback_of: rollbackOf });
  return { about: [], answer: { version } };
}
const one = (ctx: Ctx) => ctx.sql`select pg_advisory_xact_lock(hashtext('policy'))`;

export async function publish(ctx: OperatorCtx, p: { basedOn: number; doc: Record<string, unknown>; from: Date | null }): Promise<Done> {
  const faults = policyFaults(p.doc);
  if (p.from && p.from < ctx.now) faults.push({ at: "from", is: "has to be now or later" });
  if (faults.length) refuse("bad_input", faults);
  await one(ctx);
  return add(ctx, p.basedOn, p.from ?? ctx.now, p.doc, null);
}
/** Puts an earlier version back, as a new one, from now. */
export async function rollBack(ctx: OperatorCtx, p: { basedOn: number; to: number }): Promise<Done> {
  await one(ctx);
  const [was] = await ctx.sql<{ doc: object }[]>`select doc from policy where version = ${p.to}`;
  return was ? add(ctx, p.basedOn, ctx.now, was.doc, p.to) : refuse("not_found");
}
