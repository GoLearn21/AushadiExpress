/** Things that must be true of the whole system, whatever is added to it. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { capabilities } from "../src/capabilities/index.js";
import { EVENTS } from "../src/events.js";
import { jobs } from "../src/jobs.js";
import { harness } from "./harness.js";

const h = await harness();
await h.market();

describe("the database is closed to everyone but the server", () => {
  it("has row level security on every table and no policy that opens one", async () => {
    const open = await h.sql`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relrowsecurity`;
    expect(open.map((x) => x.relname)).toEqual([]);
    expect((await h.sql`select * from pg_policies where schemaname = 'public'`).length).toBe(0);
  });
  it("lets nobody else run a function", async () => {
    const open = await h.sql`select proname from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('public', oid, 'execute')`;
    expect(open.map((x) => x.proname)).toEqual([]);
  });
});

describe("the list of capabilities", () => {
  it("has one name and one address each, and a screen a person can reach", () => {
    expect(new Set(capabilities.map((c) => c.name)).size).toBe(capabilities.length);
    expect(new Set(capabilities.map((c) => `${c.method} ${c.path}`)).size).toBe(capabilities.length);
    for (const c of capabilities) expect(c.screen === "none" ? ["clock", "anyone"].includes(c.who) : c.screen.startsWith("/"), c.name).toBe(true);
  });
  it("takes no free text from a Player except their name and what they say to Rally", () => {
    const allowed = new Set(["join.firstName", "update_me.firstName", "take_turn.heard"]);
    const loose: string[] = [];
    const walk = (s: any, at: string) => {
      if (s.type === "string" && !s.format && !s.enum && !s.const && (s.maxLength === undefined || s.maxLength > 64) && !allowed.has(at)) loose.push(at);
      for (const [k, v] of Object.entries(s.properties ?? {})) walk(v, `${at}.${k}`);
      for (const v of [...(s.anyOf ?? []), ...(s.allOf ?? []), ...(s.items ? [s.items] : [])]) walk(v, at);
    };
    for (const c of capabilities) if (c.who === "player" || c.who === "signed_in") walk(z.toJSONSchema(c.input, { io: "input", unrepresentable: "any" }), c.name);
    expect(loose).toEqual([]);
  });
});

describe("events", () => {
  it("keep the field names analysis depends on (Seam 2)", () => {
    const file = new URL("../../fixtures/events.json", import.meta.url);
    if (!existsSync(file) || process.env.RALLY_ACCEPT_EVENTS) writeFileSync(file, `${JSON.stringify(EVENTS, null, 2)}\n`);
    expect(EVENTS).toEqual(JSON.parse(readFileSync(file, "utf8")));
  });
});

describe("the clock (ticket 04)", () => {
  it("answers only to the scheduler", async () => {
    expect((await h.call("GET", "/v1/clock/tick", {})).status).toBe(401);
    const p = await h.player("Ada");
    expect((await p.get("/v1/clock/tick")).status).toBe(401);
  });
  it("records every run, and no job name is used twice", async () => {
    expect((await h.tick()).status).toBe(200);
    const names = jobs().map((j) => j.name);
    expect(new Set(names).size).toBe(names.length);
    const failed = await h.sql`select job, error from job_run where error is not null or finished_at is null`;
    expect(failed).toEqual([]);
  });
});

describe("an allowance (story 113)", () => {
  it("runs out and refills with time", async () => {
    const take = async (at: string) => (await h.sql`select take_token('x', 'asks', 2, 1, ${at}::timestamptz) as ok`)[0]!.ok;
    expect([await take("2026-12-22T10:00Z"), await take("2026-12-22T10:00Z"), await take("2026-12-22T10:01Z"), await take("2026-12-22T11:00Z"), await take("2026-12-22T11:00Z")]).toEqual([true, true, false, true, false]);
  });
});
