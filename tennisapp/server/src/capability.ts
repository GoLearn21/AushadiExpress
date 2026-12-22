/**
 * What the product can do, as a list. Each capability names who may use it, what it takes, and which
 * screen it lives on, so nothing exists that a person cannot reach by tapping (ADR: GUI parity).
 *
 * A change runs in one transaction with its idempotency key: repeating a call returns the first
 * answer, byte for byte, and does nothing new. A refusal rolls everything back.
 */
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { Q } from "./db.js";
import type { Identity } from "./auth.js";
import type { Policy } from "./policy.js";
import type { Deps } from "./app.js";
import type { RefusalCode } from "./refusal.js";
import { refuse } from "./refusal.js";

export type Who = "anyone" | "signed_in" | "player" | "operator" | "clock";

export type PlayerRow = {
  id: string; market_id: string; home_facility_id: string; first_name: string; email: string | null; phone: string | null;
  sms_ok: boolean; band: string; mu: number; phi: number; sigma: number; seed_mu: number; matches_counted: number;
  max_travel_minutes: number; mark_held: boolean; paused_at: Date | null; availability_confirmed_at: Date | null;
  synthetic: boolean; created_at: Date;
};
export type Market = { id: string; name: string; timezone: string; auto_offers: boolean; review_one_in: number; synthetic: boolean };

export type Ctx = {
  /** Inside a change this is the transaction. Never open another. */
  sql: Q;
  now: Date;
  reqId: string;
  policy: Policy;
  source: "player" | "operator" | "clock" | "talk";
  playerId: string | null;
  marketId: string | null;
  deps: Deps;
};
/** What a "player" capability gets: the person and their Market are known. */
export type PlayerCtx = Ctx & { playerId: string; marketId: string; me: PlayerRow; market: Market };
export type SignedInCtx = Ctx & { identity: Identity };
export type OperatorCtx = Ctx & { marketId: string; market: Market; operator: string };
type CtxFor<W extends Who> = W extends "player" ? PlayerCtx : W extends "signed_in" ? SignedInCtx : W extends "operator" ? OperatorCtx : Ctx;

export type Capability = {
  name: string; method: "GET" | "POST"; path: string; who: Who; screen: string; input: z.ZodType;
  /** Refusals a client should expect and handle, beyond the general ones. */
  refuses: readonly RefusalCode[];
  /** false: a POST that waits on a provider, so it holds no transaction and needs no key. */
  changes: boolean;
  run(ctx: Ctx, input: never): Promise<unknown>;
};

export function capability<W extends Who, I extends z.ZodType>(c: {
  name: string;
  /** GET reads and changes nothing. POST changes, in a transaction, with an idempotency key. */
  method: "GET" | "POST";
  path: string;
  who: W;
  /** The screen a person can do this from. "none" only for machinery. */
  screen: string;
  input: I;
  refuses?: readonly RefusalCode[];
  changes?: boolean;
  run(ctx: CtxFor<W>, input: z.output<I>): Promise<unknown>;
}): Capability {
  return { refuses: [], changes: c.method === "POST", ...c } as unknown as Capability;
}

export async function market(sql: Q, id: string): Promise<Market> {
  const [m] = await sql<Market[]>`select id, name, timezone, auto_offers, review_one_in, synthetic from market where id = ${id}`;
  return m ?? refuse("not_found");
}

/** Runs a change once per key. The second caller waits for the first, then gets its answer. */
export async function once(ctx: Ctx, actor: string, key: string, name: string, input: unknown, run: () => Promise<unknown>): Promise<unknown> {
  const hash = createHash("sha256").update(JSON.stringify([name, input], (_, v: unknown) => (v instanceof Uint8Array ? createHash("sha256").update(v).digest("hex") : v))).digest("hex");
  const mine = await ctx.sql`insert into idempotency (actor, key, capability, request_hash, at)
    values (${actor}, ${key}, ${name}, ${hash}, ${ctx.now}) on conflict do nothing returning 1`;
  if (mine.length === 0) {
    const [was] = await ctx.sql<{ request_hash: string; body: unknown }[]>`select request_hash, body from idempotency where actor = ${actor} and key = ${key}`;
    return was?.request_hash === hash ? was.body : refuse("key_reused");
  }
  const body = (await run()) ?? {};
  await ctx.sql`update idempotency set body = ${ctx.sql.json(body as never)} where actor = ${actor} and key = ${key}`;
  return body;
}

export async function spend(ctx: Ctx, owner: string, bucket: keyof Policy["budgets"]): Promise<void> {
  const { capacity, perHour } = ctx.policy.budgets[bucket];
  const [row] = await ctx.sql<{ ok: boolean }[]>`select take_token(${owner}, ${bucket}, ${capacity}, ${perHour}, ${ctx.now}) as ok`;
  if (!row?.ok) refuse("too_often", { bucket });
}
