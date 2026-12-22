/**
 * Seam 1. Drives the HTTP boundary as a client would, against a real Postgres of its own. Nothing is
 * mocked but the outside world: the clock is set by the test, tokens are real ones signed by a test
 * key, and providers record what they were asked to do.
 */
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import postgres, { type Sql } from "postgres";
import { afterAll, inject } from "vitest";
import { createApp, type Deps } from "../src/app.js";
import { verifier } from "../src/auth.js";
import { NO_PROVIDERS, type Providers } from "../src/providers.js";
import type { Join } from "../src/services/people.js";
import { on } from "./setup.js";

const ISSUER = "https://test.supabase.co/auth/v1", CLOCK = "test-clock-secret-0001";
let n = 0;

export type Answer<T = any> = { status: number; body: T; headers: Headers };
export type Person = {
  id: string; name: string; subject: string; token: string;
  get<T = any>(path: string): Promise<Answer<T>>;
  /** Sends a fresh idempotency key unless one is given. */
  post<T = any>(path: string, body?: object, key?: string): Promise<Answer<T>>;
  upload<T = any>(path: string, bytes: Uint8Array, type: string): Promise<Answer<T>>;
};

/** Tuesday 2026-12-22, 10:00 in New York. Every test starts here unless it moves the clock. */
export const TUESDAY = "2026-12-22T15:00:00Z";

export async function harness(providers: Partial<Providers> = {}) {
  const url = new URL(process.env.RALLY_TEST_DATABASE_URL!);
  const template = inject("template"), name = `${template}_${process.pid}_${++n}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = postgres(url.toString(), { max: 1, onnotice: () => {} });
  for (let tries = 0; ; tries++) {
    // Postgres copies a template for one caller at a time; other files are waiting in the same queue.
    try { await admin.unsafe(`create database ${name} template ${template}`); break; }
    catch (e) { if (tries > 100) throw e; await new Promise((r) => setTimeout(r, 50)); }
  }
  await admin.end();
  const sql: Sql = postgres(on(name), { prepare: false, max: 8, onnotice: () => {} });

  const keys = await generateKeyPair("ES256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(keys.publicKey)), alg: "ES256", kid: "test" }] });
  const clock = { now: new Date(TUESDAY) };
  const logs: Array<Record<string, unknown>> = [];
  const deps: Deps = { dbRead: sql, dbWrite: sql, verify: verifier(ISSUER, jwks), now: () => clock.now, clockSecret: CLOCK, providers: { ...NO_PROVIDERS, ...providers }, build: "test", log: (l) => logs.push(l) };
  const app = createApp(deps);

  const call = async <T = any>(method: string, path: string, headers: Record<string, string>, body?: BodyInit): Promise<Answer<T>> => {
    const res = await app.request(path, { method, headers, ...(body !== undefined && { body }) });
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, headers: res.headers, body: (type.includes("json") ? await res.json() : new Uint8Array(await res.arrayBuffer())) as T };
  };
  const token = (subject: string, over: { provider?: string; email?: string; expires?: string; audience?: string } = {}) =>
    new SignJWT({ role: "authenticated", app_metadata: { provider: over.provider ?? "google" }, email: over.email ?? `${subject}@example.test` })
      .setProtectedHeader({ alg: "ES256", kid: "test" }).setIssuer(ISSUER).setSubject(subject).setAudience(over.audience ?? "authenticated").setIssuedAt().setExpirationTime(over.expires ?? "1h").sign(keys.privateKey);
  const as = (subject: string, bearer: string): Omit<Person, "id" | "name"> => ({
    subject, token: bearer,
    get: (path) => call("GET", path, { authorization: `Bearer ${bearer}` }),
    post: (path, body = {}, key = `key-${++n}-${Math.random().toString(36).slice(2)}`) => call("POST", path, { authorization: `Bearer ${bearer}`, "content-type": "application/json", "idempotency-key": key }, JSON.stringify(body)),
    upload: (path, bytes, type) => call("POST", path, { authorization: `Bearer ${bearer}`, "content-type": type, "idempotency-key": `up-${++n}-aaaaaa` }, bytes as unknown as BodyInit),
  });

  /** One Market in New York with three facilities, two of them lit. About 8 to 20 minutes apart. */
  async function market(id = "riverside") {
    await sql`insert into market ${sql({ id, name: "Riverside", timezone: "America/New_York" })}`;
    await sql`insert into facility ${sql([
      { id: `${id}-river`, market_id: id, name: "Riverside Courts", has_lights: true, lat: 40.80, lon: -73.97, meet_at: "the gate by court 1" },
      { id: `${id}-oak`, market_id: id, name: "Oak Hill Park", has_lights: true, lat: 40.83, lon: -73.95, meet_at: "the main gate" },
      { id: `${id}-north`, market_id: id, name: "Northside Park", has_lights: false, lat: 40.86, lon: -73.93, meet_at: "the main gate" },
    ])}`;
    return id;
  }
  /** A signed-in person who hasn't joined. */
  const visitor = async (subject = `sub-${++n}`) => as(subject, await token(subject));
  /** Joins through the front door, as a Player would. */
  async function player(name: string, over: Partial<Join> = {}): Promise<Person> {
    const v = await visitor(`${name.toLowerCase()}-${++n}`);
    const marketId = over.marketId ?? "riverside";
    const joined = await v.post("/v1/join", { marketId, homeFacilityId: `${marketId}-river`, firstName: name, adult: true, band: "solid", yearsAway: "none", ...over });
    if (joined.status !== 200) throw new Error(`join failed: ${JSON.stringify(joined.body)}`);
    return { ...v, id: joined.body.playerId, name };
  }
  async function operator(marketId = "riverside") {
    const v = await visitor(`op-${++n}`);
    await sql`insert into operator ${sql({ auth_subject: v.subject, market_id: marketId })}`;
    return v;
  }
  const close = async () => {
    await sql.end();
    const a = postgres(url.toString(), { max: 1, onnotice: () => {} });
    await a.unsafe(`drop database if exists ${name} with (force)`);
    await a.end();
  };
  afterAll(close);

  return {
    sql, logs, deps, app, call, token, as, market, visitor, player, operator,
    get now() { return clock.now; },
    /** Moves the clock. Nothing happens by itself: run a job to see what time did. */
    setTime: (iso: string) => { clock.now = new Date(iso); },
    async runJob(job: string, marketId = "riverside") {
      const r = await call("POST", "/v1/clock/run", { authorization: `Bearer ${CLOCK}`, "content-type": "application/json" }, JSON.stringify({ job, marketId }));
      if (r.status !== 200 || r.body.error) throw new Error(`job ${job}: ${JSON.stringify(r.body)}`);
      return r.body.changed as number;
    },
    tick: () => call("GET", "/v1/clock/tick", { authorization: `Bearer ${CLOCK}` }),
    events: (type: string) => sql<Array<{ at: Date; player_id: string | null; match_id: string | null; offer_id: string | null; req_id: string; props: any }>>`select at, player_id, match_id, offer_id, req_id, props from domain_event where type = ${type} order by at, id`,
    messages: (to?: string) => sql<Array<{ template: string; params: any; channel: string; link: string; state: string; urgent: boolean; player_id: string | null }>>`
      select template, params, channel, link, state, urgent, player_id from notification_delivery where ${to === undefined ? sql`true` : to === "operator" ? sql`player_id is null` : sql`player_id = ${to}`} order by created_at, id`,
  };
}
export type Harness = Awaited<ReturnType<typeof harness>>;
