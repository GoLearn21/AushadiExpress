/**
 * The real thing, for browser tests: the built web app, the real API and a real Postgres of its own.
 * Only two things are pretend: the sign-in service (it mails codes to an array) and the clock. This
 * file is never part of what is deployed.
 */
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { createApp } from "../../server/src/app.js";
import { verifier } from "../../server/src/auth.js";
import { migrate } from "../../server/src/migrate.js";
import { NO_PROVIDERS } from "../../server/src/providers.js";

const port = Number(process.env.E2E_PORT ?? 4199), origin = `http://localhost:${port}`, dist = fileURLToPath(new URL(`../dist-e2e/${port}`, import.meta.url));
const base = new URL(process.env.RALLY_TEST_DATABASE_URL ?? "postgres://rally:rally@127.0.0.1:54329/rally_test"), name = `rally_e2e_${port}`;
const admin = postgres(base.toString(), { max: 1, onnotice: () => {} });
await admin.unsafe(`drop database if exists ${name} with (force)`); await admin.unsafe(`create database ${name}`); await admin.end();
const at = new URL(base); at.pathname = `/${name}`;

const sql = postgres(at.toString(), { prepare: false, max: 8, onnotice: () => {} });
await migrate(sql);

const keys = await generateKeyPair("ES256"), issuer = `${origin}/auth/v1`, CLOCK = "e2e-clock-secret-0001";
const jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), alg: "ES256", kid: "e2e" }] };
let offset = 0, down = false, heard: string | null = null;
const now = () => new Date(Date.now() + offset);
const app = createApp({ dbRead: sql, dbWrite: sql, verify: verifier(issuer, createLocalJWKSet(jwks)), now, clockSecret: CLOCK, build: "e2e",
  // Listening answers with whatever the test says was said.
  providers: { ...NO_PROVIDERS, listeners: [{ name: "Test listener", hear: async () => ({ text: heard ?? "" }) }],
    // Goes nowhere: what a test looks at is the row.
    push: { publicKey: "BF94cXgocQy7ZhvMA9SmsJy8FA27UC1po-GZQBllz8T8vnjUYz6TmsqmCV26ATGU3yv5Hfiokf182qdH8KhQWNY", send: async () => ({ ok: true, id: null }) } },
  log: (l) => { if (l.level === "error") console.error(JSON.stringify(l)); } });

const people = new Map<string, { id: string; email: string }>(), codes = new Map<string, string>(), refresh = new Map<string, string>();
async function signIn(email: string) {
  const user = people.get(email) ?? { id: randomUUID(), email }; people.set(email, user);
  const access_token = await new SignJWT({ role: "authenticated", email, app_metadata: { provider: "email" } }).setProtectedHeader({ alg: "ES256", kid: "e2e" }).setIssuer(issuer).setSubject(user.id).setAudience("authenticated").setIssuedAt().setExpirationTime("1h").sign(keys.privateKey);
  const refresh_token = randomUUID(); refresh.set(refresh_token, email);
  return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { ...user, aud: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: now().toISOString() } };
}
const auth = new Hono()
  .post("/otp", async (c) => { const { email } = await c.req.json(); codes.set(email, String(100000 + Math.floor(Math.random() * 899999))); return c.json({}); })
  .post("/verify", async (c) => { const { email, token } = await c.req.json(); return codes.get(email) === token ? c.json(await signIn(email)) : c.json({ code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }, 403); })
  .post("/token", async (c) => { const { refresh_token } = await c.req.json(), email = refresh.get(refresh_token); return email ? c.json(await signIn(email)) : c.json({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid" }, 400); })
  .post("/logout", (c) => c.body(null, 204)).get("/.well-known/jwks.json", (c) => c.json(jwks));

/** Only for tests: read a code, move time, run a job, run SQL, pretend the server is down. */
const test = new Hono()
  .post("/code", async (c) => c.json({ code: codes.get((await c.req.json()).email) ?? null }))
  .post("/session", async (c) => c.json(await signIn((await c.req.json()).email)))
  .post("/time", async (c) => { offset = new Date((await c.req.json()).now).getTime() - Date.now(); return c.json({ now: now().toISOString() }); })
  .post("/heard", async (c) => { heard = (await c.req.json()).words; return c.json({}); })
  .post("/down", async (c) => { down = (await c.req.json()).down; return c.json({}); })
  .post("/job", async (c) => app.request("/v1/clock/run", { method: "POST", headers: { authorization: `Bearer ${CLOCK}`, "content-type": "application/json" }, body: JSON.stringify(await c.req.json()) }))
  .post("/sql", async (c) => { const { text, values = [] } = await c.req.json(); return c.json(await sql.unsafe(text, values)); });

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm" };
const site = new Hono().route("/auth/v1", auth).route("/__test", test)
  .use("/api/*", async (c, next) => { if (down) return c.body(null, 503); return next(); }).route("/api", app)
  .get("*", (c) => {
    const path = new URL(c.req.url).pathname, f = `${dist}${path}`, there = path !== "/" && !path.includes("..") && existsSync(f) && statSync(f).isFile();
    if (!there && /^\/(assets|ears|voice)\//.test(path)) return c.notFound();
    const file = there ? f : `${dist}/index.html`;
    return c.body(readFileSync(file), 200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  });

// One small town, from the same place every test starts.
await sql`insert into market ${sql({ id: "riverside", name: "Riverside", timezone: "America/New_York" })}`;
await sql`insert into facility ${sql([
  { id: "riverside-river", market_id: "riverside", name: "Riverside Courts", has_lights: true, lat: 40.80, lon: -73.97, meet_at: "the gate by court 1" },
  { id: "riverside-oak", market_id: "riverside", name: "Oak Hill Park", has_lights: true, lat: 40.83, lon: -73.95, meet_at: "the main gate" }])}`;
serve({ fetch: site.fetch, port, hostname: "127.0.0.1" }, () => console.log(`Rally test stack on ${origin}`));
