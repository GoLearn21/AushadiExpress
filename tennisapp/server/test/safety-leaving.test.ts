/** Leaving, taking your data with you, and knowing what we hold (ticket 18; stories 110, 111). */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { providersFrom } from "../src/config.js";
import { DATA_CLASSES, NOT_PERSONAL, ROWS_GONE, TABLES } from "../src/data-classes.js";
import { harness, type Answer, type Person } from "./harness.js";

const removed: string[] = [], signIns: { up: boolean; slow: Promise<void> | null } = { up: false, slow: null };
const h = await harness({ accounts: { async remove(subject) { await signIns.slow; if (signIns.up) removed.push(subject); return signIns.up; } } });
await h.market();
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wgARCAAgABgDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAWAQEBAQAAAAAAAAAAAAAAAAAABgj/2gAMAwEAAhADEAAAAZzC6pAAAAAH/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABBQJP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAwEBPwFP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAgEBPwFP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQAGPwJP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPyFP/9oADAMBAAIAAwAAABD/AP8A/wD/AP8A/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAwEBPxBP/8QAFBEBAAAAAAAAAAAAAAAAAAAAMP/aAAgBAgEBPxBP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPxBP/9k=", "base64");

afterEach(() => { h.setTime(NOW); signIns.up = false; signIns.slow = null; });

const put = (table: string, row: object) => h.sql`insert into ${h.sql(table)} ${h.sql(row)}`;
const NOW = "2026-12-22T15:00:00Z", LAST_WEEK = "2026-12-15T15:00:00Z", SOON = "2026-12-26T15:00:00Z";
const match = async (a: Person, b: Person, over: object = {}) => {
  const id = ulid();
  await put("match", { id, market_id: "riverside", a_id: a.id, b_id: b.id, facility_id: "riverside-river", starts_at: SOON, minutes: 90, source: "talk", state: "scheduled", answer_by: "2026-12-23T15:00:00Z", origin_req_id: "r", created_at: NOW, ...over });
  return id;
};
const ARRIVE = { marketId: "riverside", homeFacilityId: "riverside-river", firstName: "Ada", adult: true, band: "solid" };
/** Sends each request while everything about this Player is held, so they are dealt with in exactly this order. */
async function inTurn(p: Person, ...send: Array<() => Promise<Answer>>): Promise<Answer[]> {
  const sent: Array<Promise<Answer>> = [];
  await h.sql.begin(async (tx) => {
    await tx`select 1 from player where id = ${p.id} for update`;
    for (const one of send) {
      sent.push(one());
      while ((await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length < sent.length);
    }
  });
  return Promise.all(sent);
}
const message = (to: Person | null, template: string, params: object, link: string) => put("notification_delivery", { id: ulid(), market_id: "riverside", player_id: to?.id ?? null, channel: to ? "sms" : "operator", template,
  params: h.sql.json(params as never), link, next_try_at: NOW, origin_req_id: "r", created_at: NOW });

/** Two people with some of everything between them: a past match, one coming up, messages, blocks, talk. */
async function lived(name: string, otherName = "Maya") {
  const [her, maya, cy] = [await h.player(name), await h.player(otherName), await h.player("Cyrus")];
  const { id } = her, by = (over: object) => ({ player_id: id, created_at: NOW, ...over }), json = (x: object) => h.sql.json(x as never);
  await h.sql`update player set phone = ${`+1212555${id.slice(-6)}`}, phone_verified_at = ${NOW}, sms_ok = true, declared_level = 3.5, years_away = 'two_to_five', max_travel_minutes = 45, availability_confirmed_at = ${NOW}, invited_by = ${maya.id} where id = ${id}`;
  await her.upload("/v1/me/photo", JPEG, "image/jpeg");
  await her.post("/v1/invite");
  const past = await match(her, maya, { state: "confirmed", starts_at: LAST_WEEK, result: json({ outcome: "completed", sets: [[6, 4], [6, 3]] }) }), next = await match(maya, her);
  const offerId = ulid();
  await put("offer", { id: offerId, market_id: "riverside", seeker_id: maya.id, candidate_id: id, facility_id: "riverside-river", starts_at: SOON, minutes: 90, score: 80, reasons: json([`${name} is free Saturday mornings`]), policy_version: 1, state: "live", answer_by: "2026-12-24T15:00:00Z", created_at: NOW });
  await put("attestation", { id: ulid(), match_id: past, player_id: id, side: 0, canon: 1, report: json({ outcome: "completed", sets: [[6, 4], [6, 3]] }), digest: "d", feel: "same", received_at: LAST_WEEK });
  await put("commitment_event", { id: ulid(), player_id: id, opponent_id: maya.id, match_id: past, outcome: "played", said_by: "both", at: LAST_WEEK });
  await put("commitment_event", { id: ulid(), player_id: maya.id, opponent_id: id, match_id: past, outcome: "played", said_by: "both", at: LAST_WEEK });
  await put("rating_snapshot", { id: ulid(), player_id: id, market_id: "riverside", period: "2026-12-16", mu: 3.4, phi: 0.6, sigma: 0.06, matches_counted: 1, policy_version: 1, at: LAST_WEEK });
  await put("consent", { id: ulid(), player_id: id, kind: "terms", version: 1, agreed: true, at: NOW });
  await put("availability", by({ id: ulid(), weekday: 6, from_minute: 540, to_minute: 720 }));
  await put("search", by({ expires_at: SOON }));
  await put("matcher_pass", { id: `pass-${id}`, market_id: "riverside", as_of: NOW, cause: "schedule", policy_version: 1 });
  await put("hold", { player_id: id, pass_id: `pass-${id}`, pool: 4, near_fits: json([]), at: NOW });
  await put("conversation", { player_id: id, turn: 3, memory: json({ about: maya.id, say: `Asked ${otherName}.` }), at: NOW });
  await put("conversation", { player_id: maya.id, turn: 5, memory: json({ about: id, say: `${name} is free Saturday.` }), at: NOW });
  await put("saved_item", { id: ulid(), player_id: id, item: json({ what: "ask", playerId: maya.id, startsAt: SOON }), at: NOW });
  await put("saved_item", { id: ulid(), player_id: maya.id, item: json({ what: "ask", playerId: id, startsAt: SOON }), at: NOW });
  await put("push_subscription", by({ endpoint: `https://push.test/${id}`, keys: json({ auth: "a" }) }));
  await put("feedback", by({ id: ulid(), market_id: "riverside", category: "idea", screen: "/me" }));
  await put("court_correction", by({ id: ulid(), facility_id: "riverside-river", field: "has_lights", value: "false" }));
  await put("report", { id: ulid(), market_id: "riverside", reporter_id: maya.id, accused_id: id, category: "harassed", severity: "same_day", due_at: SOON, created_at: NOW });
  await put("block", { blocker_id: id, blocked_id: cy.id, at: NOW });
  await put("support_minutes", { id: ulid(), market_id: "riverside", operator_subject: "op", player_id: id, cause: "no_offer", capability: "ops", seconds: 60, at: NOW });
  await message(her, "score_to_agree", { name: otherName, score: "6-4 6-3" }, `/match/${past}`);
  await message(maya, "both_confirmed", { name, when: "Saturday, 10 am", court: "Riverside Courts" }, `/match/${next}`);
  await message(maya, "offer_ready", { name, when: "Saturday, 10 am" }, "/");
  await message(null, "op_paused", { player: name }, "/operator");
  await put("idempotency", { actor: maya.subject, key: `k-${id}`, capability: "take_turn", request_hash: "x", body: json({ say: `You're on with ${name}.` }), at: NOW });
  return { her, maya, cy, past, next, offerId };
}
/** Every row of every table, as text. Photos come out as hex. */
async function dump(): Promise<string> {
  const tables = await h.sql<{ t: string }[]>`select c.relname as t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition`;
  return (await Promise.all(tables.map(async ({ t }) => (await h.sql`select x::text as row from ${h.sql(t)} x`).map((r) => `${t}: ${r.row}`)))).flat().join("\n");
}

describe("what we hold", () => {
  it("has every column of every table named as personal or not, once", async () => {
    const columns = await h.sql<{ name: string }[]>`select c.relname || '.' || a.attname as name from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition and a.attnum > 0 and not a.attisdropped`;
    const real = columns.map((c) => c.name).sort(), listed = [...DATA_CLASSES.keys(), ...NOT_PERSONAL].sort();
    expect(listed.filter((x, i) => x === listed[i + 1]), "listed twice").toEqual([]);
    expect(real.filter((x) => !listed.includes(x)), "say in data-classes.ts what these are").toEqual([]);
    expect(listed.filter((x) => !real.includes(x)), "no longer exist").toEqual([]);
  });
  it("points at a Player nowhere that isn't listed as personal", async () => {
    const refs = await h.sql<{ name: string }[]>`select c.conrelid::regclass || '.' || a.attname as name from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.confrelid = 'player'::regclass`;
    expect(refs.map((r) => r.name).filter((x) => !DATA_CLASSES.has(x))).toEqual([]);
  });
});

describe("leaving (story 110)", () => {
  it("needs to be sure", async () => {
    const ada = await h.player("Ada");
    for (const body of [{}, { sure: false }]) expect((await ada.post("/v1/me/delete", body)).body.error.code).toBe("bad_input");
    expect((await ada.get("/v1/me")).status).toBe(200);
  });
  it("leaves no trace of who they were in any table", async () => {
    const { her } = await lived("Zephyrine");
    const [was] = await h.sql`select phone from player where id = ${her.id}`;
    const before = await dump();
    for (const it of ["Zephyrine", her.subject, `${her.subject}@example.test`, was!.phone, JPEG.subarray(-40).toString("hex")]) expect(before, it).toContain(it);

    signIns.up = true;
    expect((await her.post("/v1/me/delete", { sure: true })).status).toBe(200);
    h.setTime("2026-12-22T15:02:00Z");
    expect(await h.runJob("remove_sign_ins")).toBe(1);
    expect(removed).toEqual([her.subject]);
    const after = await dump();
    const left = after.split("\n").filter((row) => [/zephyrine/i, was!.phone, "ffd8ff"].some((x) => (x instanceof RegExp ? x.test(row) : row.includes(x as string))));
    expect(left).toEqual([]);
  });
  it("empties every column marked erase", async () => {
    const { her } = await lived("Ada");
    await her.post("/v1/me/delete", { sure: true });
    for (const { table, whose } of ROWS_GONE) expect(await h.sql`select 1 from ${h.sql(table)} where ${h.sql(whose)} = ${her.id}`, table).toHaveLength(0);
    // Tables that stay, with some columns emptied. Both lists are written out, so a new one has to be thought about.
    const partly = [...DATA_CLASSES].filter(([k, v]) => v.onDelete === "erase" && !TABLES[k.split(".")[0]!]!.gone).map(([k]) => k);
    const others = ["block", "client_error", "idempotency", "rate_bucket", "auth_removal"];
    expect(partly.filter((k) => !k.startsWith("player.") && !others.includes(k.split(".")[0]!)).sort()).toEqual(["audit_event.props", "domain_event.props", "offer.reasons"]);
    expect(await h.sql`select 1 from block where ${her.id} in (blocker_id, blocked_id)`).toHaveLength(0);
    expect(await h.sql`select 1 from rate_bucket where owner = ${her.id}`).toHaveLength(0);
    expect(await h.sql`select 1 from idempotency where actor = ${her.subject}`).toHaveLength(0);
    expect(await h.sql`select 1 from domain_event where player_id = ${her.id} and props <> '{}'`).toHaveLength(0);
    expect(await h.sql`select 1 from audit_event where actor = ${her.id} and props <> '{}'`).toHaveLength(0);
    expect(await h.sql`select 1 from offer where ${her.id} in (seeker_id, candidate_id) and reasons <> '[]'`).toHaveLength(0);

    const empty = { auth_provider: "gone", auth_subject: `gone:${her.id}`, first_name: "Former player", email: null, phone: null, phone_verified_at: null, sms_ok: false,
      max_travel_minutes: 30, declared_level: null, years_away: "none", availability_confirmed_at: null, invited_by: null };
    expect(partly.filter((k) => k.startsWith("player.")).map((k) => k.slice(7)).sort()).toEqual(Object.keys(empty).sort());
    expect((await h.sql`select * from player where id = ${her.id}`)[0]).toMatchObject({ ...empty, deleted_at: h.now });
  });
  it("keeps what happened in matches, against Former player", async () => {
    const { her, maya, past } = await lived("Ada");
    await her.post("/v1/me/delete", { sure: true });
    expect((await h.sql`select state, result from match where id = ${past}`)[0]).toMatchObject({ state: "confirmed", result: { sets: [[6, 4], [6, 3]] } });
    expect(await h.sql`select outcome from commitment_event where match_id = ${past} order by outcome`).toEqual([{ outcome: "played" }, { outcome: "played" }]);
    expect(await h.sql`select side, digest from attestation where match_id = ${past}`).toEqual([{ side: 0, digest: "d" }]);
    expect(await h.sql`select mu from rating_snapshot where player_id = ${her.id}`).toEqual([{ mu: 3.4 }]);
    expect(await h.sql`select category from report where accused_id = ${her.id}`).toEqual([{ category: "harassed" }]);
    expect((await maya.get("/v1/me/export")).body.matches[0]).toMatchObject({ with: "Former player", state: "confirmed" });
  });
  it("calls off what was coming up without a mark against the other person, who isn't told it was a goodbye", async () => {
    const { her, maya, next, offerId } = await lived("Ada");
    await her.post("/v1/me/delete", { sure: true });
    await h.runJob("offer_deadline");
    expect((await h.sql`select state from match where id = ${next}`)[0]!.state).toBe("cancelled");
    expect((await h.sql`select state from offer where id = ${offerId}`)[0]!.state).toBe("superseded");
    expect(await h.sql`select outcome from commitment_event where match_id = ${next} and player_id = ${maya.id}`).toEqual([{ outcome: "not_their_doing" }]);
    const told = await h.messages(maya.id);
    expect(JSON.stringify(told)).not.toMatch(/Ada|account|delete|left Rally/);
    expect((await maya.get("/v1/messages")).body.messages).toContainEqual(expect.objectContaining({ title: "Your match is off", body: "Saturday, 10 am is off. Nothing you did. Want another one?" }));
    expect((await h.messages(her.id))).toEqual([]);
  });
  it("forgets them in other people's conversations and lists, and leaves everyone else alone", async () => {
    const { her, maya } = await lived("Ada");
    const [other, bo] = [await h.player("Ada"), await h.player("Bo")];
    const theirs = await match(other, bo);
    await message(bo, "both_confirmed", { name: "Ada", when: "Saturday, 10 am", court: "Riverside Courts" }, `/match/${theirs}`);
    await her.post("/v1/me/delete", { sure: true });
    expect(await h.sql`select 1 from conversation where player_id = ${maya.id}`).toHaveLength(0);
    expect(await h.sql`select 1 from saved_item where player_id = ${maya.id}`).toHaveLength(0);
    // The other Ada is still Ada.
    expect((await h.messages(bo.id))[0]!.params.name).toBe("Ada");
  });
  it("leaves people in other Markets alone when the name is also a word", async () => {
    await h.market("harbor");
    const [will, far] = [await h.player("Will"), await h.player("Fay", { marketId: "harbor" })];
    await put("conversation", { player_id: far.id, turn: 1, memory: h.sql.json({ say: "Will Saturday work?" }), at: NOW });
    await put("idempotency", { actor: far.subject, key: "her-own-turn", capability: "take_turn", request_hash: "x", body: h.sql.json({ say: "Will Saturday work?" }), at: NOW });
    await will.post("/v1/me/delete", { sure: true });
    expect(await h.sql`select 1 from conversation where player_id = ${far.id}`).toHaveLength(1);
    expect(await h.sql`select 1 from idempotency where key = 'her-own-turn'`).toHaveLength(1);
  });
  it("finds someone else for a person who was being offered them", async () => {
    const marketId = await h.market("lakeside");
    const [ada, bo, cy] = [await h.player("Ada", { marketId }), await h.player("Bo", { marketId }), await h.player("Cy", { marketId })];
    for (const p of [bo, cy]) await put("availability", { id: ulid(), player_id: p.id, weekday: 6, from_minute: 540, to_minute: 720, created_at: NOW });
    await put("offer", { id: ulid(), market_id: marketId, seeker_id: bo.id, candidate_id: ada.id, facility_id: `${marketId}-river`, starts_at: SOON, minutes: 90, score: 80, policy_version: 1, state: "live", answer_by: "2026-12-24T15:00:00Z", created_at: NOW });
    await ada.post("/v1/me/delete", { sure: true });
    expect((await bo.get("/v1/offer")).body.offer).toBeNull();
    await h.runJob("offer_deadline", marketId);
    await h.runJob("search_pass", marketId);
    expect(await h.sql`select candidate_id, state from offer where seeker_id = ${bo.id} order by created_at, id`).toEqual([{ candidate_id: ada.id, state: "superseded" }, { candidate_id: cy.id, state: "queued" }]);
  });
  it("also forgets a name they used before", async () => {
    const { her, maya, offerId } = await lived("Quillon");
    await h.sql`update notification_delivery set link = '/offer', dedupe_key = ${`offer:${offerId}`} where player_id = ${maya.id} and template = 'offer_ready'`;
    await her.post("/v1/me", { firstName: "Ada" });
    await her.post("/v1/me/delete", { sure: true });
    expect((await h.messages(maya.id)).filter((m) => m.params.name).map((m) => m.params.name)).toEqual(["Former player", "Former player"]);
  });
  it("takes a problem their phone told us about with them, and shows it to them before that", async () => {
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    const problem = async (p: Person, message: string) => h.call("POST", "/v1/oops", { "content-type": "application/json" }, JSON.stringify({ message, screen: "other", reqId: (await p.post("/v1/invite")).headers.get("x-rally-req") }));
    await problem(ada, "could not draw Ada"); await problem(bo, "could not draw Bo");
    expect((await ada.get("/v1/me/export")).body.problems.map((x: { message: string }) => x.message)).toEqual(["could not draw Ada"]);
    await ada.post("/v1/me/delete", { sure: true });
    expect(await h.sql`select message from client_error`).toEqual([{ message: "could not draw Bo" }]);
  });
  it("is not what happens to someone the Operator removed: what they did stays readable", async () => {
    const { her } = await lived("Ada");
    await h.sql`update player set deleted_at = ${NOW} where id = ${her.id}`;
    await h.runJob("remove_sign_ins");
    expect(await h.sql`select 1 from block where blocker_id = ${her.id}`).toHaveLength(1);
    expect(await h.messages(her.id)).toHaveLength(1);
  });
  it("signs them out of everything at once, and lets the same sign-in start again as someone new", async () => {
    const { her } = await lived("Ada");
    expect((await Promise.all([her.post("/v1/me/delete", { sure: true }), her.post("/v1/me/delete", { sure: true })])).every((r) => [200, 403].includes(r.status))).toBe(true);
    expect((await h.events("account_deleted")).filter((e) => e.player_id === her.id)).toHaveLength(1);
    expect((await her.get("/v1/me")).body.error.code).toBe("not_joined");
    const again = await her.post("/v1/join", ARRIVE);
    expect(again.status).toBe(200);
    expect(again.body.playerId).not.toBe(her.id);
    expect((await her.get("/v1/me/export")).body.matches).toEqual([]);
    // Their sign-in is in use again, so it is no longer waiting to be deleted.
    signIns.up = true;
    h.setTime("2026-12-22T15:02:00Z");
    await h.runJob("remove_sign_ins");
    expect(removed).not.toContain(her.subject);
  });
  it("lets nobody start again on a sign-in that has been deleted, however long their token lasts", async () => {
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    for (const p of [ada, bo]) await p.post("/v1/me/delete", { sure: true });
    h.setTime("2026-12-22T15:02:00Z");
    // Ada comes back while the provider is still thinking about it.
    let answer!: () => void;
    signIns.up = true; signIns.slow = new Promise((done) => { answer = done; });
    const job = h.runJob("remove_sign_ins");
    while (!(await h.sql`select 1 from pg_stat_activity where datname = current_database() and state = 'idle in transaction'`).length);
    const back = ada.post("/v1/join", ARRIVE);
    while (!(await h.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length);
    answer();
    await job;
    expect(removed).toEqual(expect.arrayContaining([ada.subject, bo.subject]));
    for (const r of [await back, await bo.post("/v1/join", ARRIVE)]) expect([r.status, r.body.error?.code]).toEqual([401, "signed_out"]);
    expect(await h.sql`select 1 from player where auth_subject in (${ada.subject}, ${bo.subject})`).toHaveLength(0);
  });
  it("keeps the sign-in of someone who also runs a Market", async () => {
    const ada = await h.player("Ada");
    await put("operator", { auth_subject: ada.subject, market_id: "riverside" });
    await ada.post("/v1/me/delete", { sure: true });
    signIns.up = true;
    h.setTime("2026-12-22T15:02:00Z");
    await h.runJob("remove_sign_ins");
    expect(removed).not.toContain(ada.subject);
  });
  it("tries again until the sign-in is gone, and tells the Operator after a day", async () => {
    const ada = await h.player("Ada");
    await ada.post("/v1/me/delete", { sure: true });
    h.setTime("2026-12-22T15:02:00Z");
    await h.runJob("remove_sign_ins");
    const late = async () => (await h.messages("operator")).filter((m) => m.template === "op_job_failed");
    expect([await h.sql`select 1 from auth_removal where subject = ${ada.subject}`, await late()].map((x) => x.length)).toEqual([1, 0]);
    h.setTime("2026-12-23T15:00:01Z");
    await h.runJob("remove_sign_ins"); await h.runJob("remove_sign_ins");
    expect(await late()).toHaveLength(1);
    signIns.up = true;
    await h.runJob("remove_sign_ins");
    expect(removed).toContain(ada.subject);
    // What says the sign-in is gone goes too, once no token for it could still work.
    h.setTime("2026-12-31T15:00:00Z");
    await h.runJob("remove_sign_ins");
    expect(await h.sql`select 1 from auth_removal where market_id = 'riverside'`).toHaveLength(0);
  });
  it("clears up after a change from another phone that landed a moment too late", async () => {
    const ada = await h.player("Ada");
    await ada.post("/v1/me/delete", { sure: true });
    signIns.up = true;
    await h.runJob("remove_sign_ins");
    await put("availability", { id: ulid(), player_id: ada.id, weekday: 6, from_minute: 540, to_minute: 720, created_at: NOW });
    await put("idempotency", { actor: ada.subject, key: "late-key", capability: "save", request_hash: "x", at: NOW });
    h.setTime("2026-12-22T15:02:00Z");
    await h.runJob("remove_sign_ins");
    expect(await h.sql`select 1 from availability where player_id = ${ada.id}`).toHaveLength(0);
    expect(await h.sql`select 1 from idempotency where actor = ${ada.subject}`).toHaveLength(0);
  });
  it("sends nothing in their name that was still on its way when they left", async () => {
    const { her, maya, past } = await lived("Quimby");
    const [left, asked] = await inTurn(her, () => her.post("/v1/me/delete", { sure: true }), () => her.post(`/v1/matches/${past}/again`, { startsAt: "2026-12-27T15:00:00Z" }));
    expect([left!.status, asked!.status, asked!.body.error?.code]).toEqual([200, 403, "not_joined"]);
    expect(await h.sql`select 1 from match where state = 'asked' and a_id = ${her.id}`).toHaveLength(0);
    expect(JSON.stringify(await h.messages(maya.id))).not.toContain("Quimby");
  });
  it("sends no score in their name either", async () => {
    const { her, maya } = await lived("Quimby");
    const unscored = await match(her, maya, { starts_at: "2026-12-21T15:00:00Z" });
    const [, score] = await inTurn(her, () => her.post("/v1/me/delete", { sure: true }), () => her.post(`/v1/matches/${unscored}/score`, { score: { outcome: "completed", sets: [[6, 4], [6, 3]] } }));
    expect([score!.status, score!.body.error?.code]).toEqual([403, "not_joined"]);
    expect(JSON.stringify(await h.messages(maya.id))).not.toContain("Quimby");
  });
  it("lets a report through that was sent just as they left", async () => {
    const { her, maya, past } = await lived("Ada");
    await her.post("/v1/people/report", { matchId: past, category: "other" });
    const both = await inTurn(her, () => her.post("/v1/me/delete", { sure: true }), () => her.post("/v1/people/report", { matchId: past, category: "threatened" }));
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await h.sql`select category, severity from report where reporter_id = ${her.id} and accused_id = ${maya.id}`).toEqual([{ category: "threatened", severity: "page_now" }]);
  });
  it("asks the sign-in provider the way it expects, and only believes it when the sign-in is really gone", async () => {
    const got: unknown[] = [], answers = [200, 404, 500, 401];
    const server = createServer((req, res) => { got.push([req.method, req.url, req.headers.apikey, req.headers.authorization]); res.writeHead(answers.shift()!).end("{}"); });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { accounts } = providersFrom({ SUPABASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, SUPABASE_SECRET_KEY: "hush" });
    expect([await accounts!.remove("sub-1"), await accounts!.remove("sub-1"), await accounts!.remove("sub-1"), await accounts!.remove("sub-1")]).toEqual([true, true, false, false]);
    expect(got[0]).toEqual(["DELETE", "/auth/v1/admin/users/sub-1", "hush", undefined]);
    await new Promise((done) => { server.closeAllConnections(); server.close(done); });
    expect(await accounts!.remove("sub-1")).toBe(false);
    expect(providersFrom({ SUPABASE_URL: "http://x.test" }).accounts).toBeNull();
  });
  it("holds up when both leave at the same moment, or the other person says yes just then", async () => {
    const { her, maya } = await lived("Ada");
    const both = await Promise.all([her.post("/v1/me/delete", { sure: true }), maya.post("/v1/me/delete", { sure: true })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const [ada, bo] = [await h.player("Ada"), await h.player("Bo")];
    const ask = await match(ada, bo, { state: "asked", starts_at: "2026-12-28T15:00:00Z" });
    const [left, yes] = await Promise.all([ada.post("/v1/me/delete", { sure: true }), bo.post(`/v1/matches/${ask}/accept`)]);
    expect([left.status, yes.status < 500]).toEqual([200, true]);
    expect(await h.sql`select 1 from match where state in ('asked', 'scheduled') and (${her.id} in (a_id, b_id) or ${ada.id} in (a_id, b_id))`).toHaveLength(0);
  });
});

describe("taking your data with you (story 111)", () => {
  it("has everything about them, and nobody else beyond a first name", async () => {
    const { her, maya, cy } = await lived("Ada");
    await h.sql`update player set phone = '+12125550177', mu = 4.4321 where id = ${maya.id}`;
    const { status, body } = await her.get("/v1/me/export");
    expect(status).toBe(200);
    expect(body.you).toMatchObject({ firstName: "Ada", email: `${her.subject}@example.test`, signInId: her.subject, homeCourt: "Riverside Courts", levelYouSaid: 3.5, maxTravelMinutes: 45, wasInvited: true });
    expect(body.photo).toMatch(/^data:image\/jpeg;base64,\/9j/);
    expect(body.matches).toMatchObject([
      { with: "Maya", state: "confirmed", youAsked: true, court: "Riverside Courts", scoreYouSent: { sets: [[6, 4], [6, 3]] }, howItFelt: "same", startsAt: "2026-12-15T15:00:00.000Z" },
      { with: "Maya", state: "scheduled", youAsked: false },
    ]);
    expect(body.showingUp).toMatchObject([{ with: "Maya", outcome: "played" }]);
    expect(body.times).toMatchObject([{ weekday: 6, from: 540, to: 720 }]);
    expect(body.levelHistory).toMatchObject([{ period: "2026-12-16", rating: 3.4 }]);
    expect(body.messages).toMatchObject([{ title: "Maya sent the score", body: "6-4 6-3. Is that right?", by: "sms" }]);
    expect(body.youBlocked).toMatchObject([{ who: "Cyrus" }]);
    expect(body.agreements).toHaveLength(1);
    expect(body.savedWhileDriving).toMatchObject([{ item: { what: "ask", startsAt: SOON } }]);
    for (const k of ["invites", "notificationsGoTo", "feedback", "courtCorrections", "timeWeSpentHelping", "waitingForYou", "lookingFor", "conversation"]) expect(body[k], k).toHaveLength(1);
    expect(body.activity.map((x: { what: string }) => x.what)).toEqual(expect.arrayContaining(["joined", "invite_made"]));

    const all = JSON.stringify(body);
    for (const theirs of [maya.id, maya.subject, cy.id, cy.subject, "+12125550177", "4.4321"]) expect(all).not.toContain(theirs);
    expect((await h.events("data_exported")).filter((e) => e.player_id === her.id)).toHaveLength(1);
  });
  it("does not tell them that someone reported or blocked them, or why someone cancelled", async () => {
    const { her, maya } = await lived("Ada");
    await match(maya, her, { state: "cancelled", cancelled_by: 0, cancel_reason: "felt_unsafe", closed_at: NOW });
    await put("block", { blocker_id: maya.id, blocked_id: her.id, at: NOW });
    const { body } = await her.get("/v1/me/export");
    expect(body.youReported).toEqual([]);
    expect(JSON.stringify(body)).not.toMatch(/harassed|felt_unsafe/);
    expect(body.youBlocked.map((b: { who: string }) => b.who)).toEqual(["Cyrus"]);
  });
});
