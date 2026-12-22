/**
 * The Rally API. A portable HTTP app: Vercel is one adapter, a container is another. Everything a
 * request needs from outside (database, clock, token check, providers) comes in through `Deps`.
 */
import { createHash } from "node:crypto";
import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ulid } from "ulid";
import type { Verify } from "./auth.js";
import { market, once, type Capability, type Ctx, type PlayerRow } from "./capability.js";
import { capabilities } from "./capabilities/index.js";
import type { Db } from "./db.js";
import { policyAt, type Policy } from "./policy.js";
import type { Providers } from "./providers.js";
import { Refusal, refuse } from "./refusal.js";

export type Deps = Db & {
  verify: Verify;
  now(): Date;
  /** The scheduler's shared secret. Unset means no job can be run over HTTP. */
  clockSecret: string | null;
  providers: Providers;
  build: string;
  log(line: Record<string, unknown>): void;
};

/** Served with every response so the client can show it on a "couldn't sync" state. */
export const REQ_HEADER = "x-rally-req";
const MIN_SUPPORTED_CLIENT = "0.2.0";
const MAX_BODY = 600_000;

/** A Player in logs: stable, and not their id. */
export const pseudonym = (playerId: string) => createHash("sha256").update(`rally-log:${playerId}`).digest("hex").slice(0, 16);

const PLAYER = ["id", "market_id", "home_facility_id", "first_name", "email", "phone", "sms_ok", "band", "mu", "phi", "sigma", "seed_mu",
  "matches_counted", "max_travel_minutes", "mark_held", "paused_at", "availability_confirmed_at", "synthetic", "created_at"] as const;

export function createApp(deps: Deps) {
  const app = new Hono();
  let policy: { until: number; is: Policy } | null = null;
  const currentPolicy = async (now: Date) => {
    if (!policy || now.getTime() >= policy.until || now.getTime() < policy.until - 60_000) policy = { until: now.getTime() + 15_000, is: await policyAt(deps.dbRead, now) };
    return policy.is;
  };

  app.get("/status", async (c) => {
    c.header("cache-control", "no-store"); c.header(REQ_HEADER, ulid());
    const [row] = await deps.dbRead`select 1 as one`;
    return c.json({ policyVersion: (await currentPolicy(deps.now())).version, minSupportedClient: MIN_SUPPORTED_CLIENT, build: deps.build, database: row?.one === 1 ? "ok" : "unreachable" });
  });

  for (const cap of capabilities) app.on(cap.method, cap.path, (c) => handle(c, cap));
  app.notFound((c) => c.json({ error: { code: "not_found", say: "I can't find that." } }, 404));

  async function handle(c: Context, cap: Capability): Promise<Response> {
    const began = performance.now(), reqId = ulid(), now = deps.now();
    c.header(REQ_HEADER, reqId);
    c.header("cache-control", "private, no-store");
    c.header("x-rally-min-client", MIN_SUPPORTED_CLIENT);
    let outcome = "ok", who: string | null = null, marketId: string | null = null, version = 0;
    try {
      const p = await currentPolicy(now);
      version = p.version;
      c.header("x-rally-policy", String(version));
      const input = cap.input.safeParse({ ...(cap.method === "GET" ? c.req.query() : await readBody(c)), ...c.req.param() });
      if (!input.success) refuse("bad_input", input.error.issues.map((i) => ({ at: i.path.join("."), is: i.message })));

      const identity = cap.who === "anyone" || cap.who === "clock" ? null : await deps.verify(c.req.header("authorization"));
      if (cap.who === "clock" && (!deps.clockSecret || c.req.header("authorization") !== `Bearer ${deps.clockSecret}`)) refuse("signed_out");
      if (cap.who !== "anyone" && cap.who !== "clock" && !identity) refuse("signed_out");

      const run = async (sql: Ctx["sql"]) => {
        const ctx: Ctx = { sql, now, reqId, policy: p, source: cap.who === "operator" ? "operator" : cap.who === "clock" ? "clock" : "player", playerId: null, marketId: null, deps };
        let full: Ctx & Record<string, unknown> = { ...ctx, identity };
        if (cap.who === "player") {
          const [me] = await sql<PlayerRow[]>`select ${sql(PLAYER as unknown as string[])} from player where auth_subject = ${identity!.subject} and deleted_at is null`;
          if (!me) refuse("not_joined");
          who = me.id; marketId = me.market_id;
          full = { ...full, me, playerId: me.id, marketId: me.market_id, market: await market(sql, me.market_id) };
        }
        if (cap.who === "operator") {
          const wanted = (input.data as { marketId?: string }).marketId ?? null;
          const [row] = await sql<{ market_id: string }[]>`select market_id from operator where auth_subject = ${identity!.subject} and (${wanted}::text is null or market_id = ${wanted}) order by market_id limit 1`;
          if (!row) refuse("not_operator");
          marketId = row.market_id;
          full = { ...full, operator: identity!.subject, marketId, market: await market(sql, marketId) };
        }
        if (!cap.changes) return (await cap.run(full, input.data as never)) ?? {};
        const body = async () => {
          const out = await cap.run(full, input.data as never);
          await sql`insert into audit_event ${sql({ id: ulid(), at: now, source: ctx.source, actor: who ?? identity?.subject ?? "clock", market_id: marketId,
            capability: cap.name, subject: (input.data as { id?: string }).id ?? null, req_id: reqId, props: sql.json({}) })}`;
          return out;
        };
        if (cap.who === "clock" || cap.who === "anyone") return (await body()) ?? {};
        const key = c.req.header("idempotency-key");
        if (!key || !/^[\w-]{8,64}$/.test(key)) refuse("key_missing");
        return once(full, identity!.subject, key, cap.name, input.data, body);
      };
      const out = cap.method === "GET" ? await run(deps.dbRead) : !cap.changes ? await run(deps.dbWrite) : await deps.dbWrite.begin((tx) => run(tx));
      return out instanceof Response ? withHeaders(out, c) : c.json(out as object);
    } catch (e) {
      if (e instanceof Refusal) {
        outcome = e.code;
        return c.json({ error: { code: e.code, say: e.say, ...(e.detail !== undefined && { detail: e.detail }) }, reqId }, e.status as ContentfulStatusCode);
      }
      outcome = "error";
      const err = e as Error & { code?: string };
      deps.log({ level: "error", req_id: reqId, capability: cap.name, name: err.name, code: err.code, message: err.message, stack: err.stack });
      return c.json({ error: { code: "unavailable", say: "Something went wrong on our side. Nothing you did." }, reqId }, 500);
    } finally {
      deps.log({ level: "info", req_id: reqId, capability: cap.name, player_h: who && pseudonym(who), market_id: marketId, policy_version: version,
        client_version: c.req.header("x-rally-client") ?? null, build: deps.build, outcome, ms: Math.round(performance.now() - began) });
    }
  }
  return app;
}

/** JSON, or a file with its fields in the query string (`file` is the bytes). */
async function readBody(c: Context): Promise<Record<string, unknown>> {
  if (Number(c.req.header("content-length") ?? 0) > MAX_BODY) refuse("too_long");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > MAX_BODY) refuse("too_long");
  const type = c.req.header("content-type") ?? "";
  if (!type.startsWith("application/json")) return bytes.length ? { ...c.req.query(), file: bytes, type } : { ...c.req.query() };
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes) || "{}");
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch { /* refused below */ }
  return refuse("bad_input");
}
function withHeaders(out: Response, c: Context): Response {
  const headers = new Headers(out.headers);
  for (const h of [REQ_HEADER, "x-rally-policy", "x-rally-min-client"]) { const v = c.res.headers.get(h); if (v) headers.set(h, v); }
  if (!headers.has("cache-control")) headers.set("cache-control", "private, no-store");
  return new Response(out.body, { status: out.status, headers });
}
