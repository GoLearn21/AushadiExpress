/** One Player's page (ticket 19), and what Players can tell the Operator without typing a word. */
import { ulid } from "ulid";
import { describe, expect, it } from "vitest";
import { harness } from "./harness.js";
import { desk, said } from "./ops.setup.js";

const h = await harness(), d = desk(h);
/** Nobody has to be signed in. */
const oops = (body: object) => h.call("POST", "/v1/oops", { "content-type": "application/json" }, JSON.stringify(body));

describe("a Player's page", () => {
  it("shows their level, their record, their matches and why they were paused", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.match(t, ana, ben);
    await d.free(ben);
    await ana.post(`/v1/matches/${id}/no-show`); await ben.post(`/v1/matches/${id}/contest`);
    await t.op.does(`no-shows/${id}/rule`, { playerId: ben.id, counts: true });
    await d.offer(t, ben, ana, { state: "declined", decline_reason: "wrong_time" });
    const { body } = await t.op.get(`/v1/operator/player/${ben.id}`);
    expect(body).toMatchObject({ id: ben.id, firstName: "Ben", home: "Riverside Courts", hasPhone: false, paused: null, left: false, times: ["Saturdays, 8 am to 12 pm"],
      level: { matchesCounted: 0 }, commitment: { kept: 0, counted: 1, noShows: 1, misses: [{ matchId: id, what: "Didn't come", with: { id: ana.id, firstName: "Ana" } }] },
      matches: [{ id, with: { firstName: "Ana" }, when: "today, 8 am", court: "Riverside Courts", state: "Cancelled, no show", score: null }], offers: [{ state: "Declined", whyNot: "Wrong time" }], reports: [] });
  });
  it("tells what they did, what they were told and what broke, with the request behind each", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people;
    const { body } = await t.op.does("matches", { askerId: ana.id, otherId: ben.id, startsAt: "2026-12-26T15:00:00Z", facilityId: `${t.marketId}-river`, bothAgreed: false });
    const [asked] = (await h.events("asked")).filter((e) => e.match_id === body.matchId);
    await oops({ message: "Could not draw the card", build: "b1", screen: "/match", reqId: asked!.req_id });
    const { moments } = (await t.op.get(`/v1/operator/player/${ana.id}`)).body.timeline;
    expect(moments.map((m: any) => [m.kind, m.what, m.reqId === asked!.req_id])).toEqual(expect.arrayContaining([["event", "Asked", true], ["problem", "Could not draw the card", true], ["support", "Force match", expect.any(Boolean)]]));
    const theirs = (await t.op.get(`/v1/operator/player/${ben.id}`)).body.timeline.moments;
    expect(theirs).toContainEqual(expect.objectContaining({ kind: "message", what: '"Ana wants to play" by email, queued', when: "today, 10 am", reqId: asked!.req_id }));
  });
  it("goes back page by page without losing or repeating anything", async () => {
    const t = await d.town("Ana"), [ana] = t.people;
    // Seventy things, five at a time, so a page ends in the middle of five.
    await h.sql`insert into support_minutes ${h.sql(Array.from({ length: 73 }, (_, i) => ({ id: ulid(), market_id: t.marketId, operator_subject: t.op.subject, player_id: ana.id, cause: "x", capability: `c${i}`, seconds: 1, at: new Date(Date.UTC(2026, 11, 1, 0, Math.floor(i / 5))) })))}`;
    const seen: string[] = []; let next: string | null = null, pages = 0;
    do {
      const { timeline } = (await t.op.get(`/v1/operator/player/${ana.id}${next ? `?before=${next}` : ""}`)).body as { timeline: { moments: Array<{ kind: string; what: string }>; next: string | null } };
      seen.push(...timeline.moments.filter((m) => m.kind === "support").map((m) => m.what)); next = timeline.next; pages++;
    } while (next && pages < 9);
    expect([seen.length, new Set(seen).size, pages]).toEqual([73, 73, 2]);
  });
  it("opens their number and email only when asked, and writes down who looked", async () => {
    const t = await d.town("Ana"), [ana] = t.people;
    await h.sql`update player set phone = '+12125550123' where id = ${ana.id}`;
    const page = (await t.op.get(`/v1/operator/player/${ana.id}`)).body;
    expect(page.hasPhone).toBe(true); expect(JSON.stringify(page)).not.toMatch(/2125550123|example\.test/);
    expect((await t.op.post(`/v1/operator/player/${ana.id}/contact`)).body).toEqual({ phone: "+12125550123", email: expect.stringContaining("@") });
    expect(await h.sql`select actor from audit_event where capability = 'open_contact' and subject = ${ana.id}`).toEqual([{ actor: t.op.subject }]);
  });
  it("can be found by the start of a name", async () => {
    const t = await d.town("Ana", "Andre", "Ben"), u = await d.town("Anders");
    expect((await t.op.get("/v1/operator/players?name=AN")).body.people.map((p: any) => p.firstName)).toEqual(["Ana", "Andre"]);
    expect((await t.op.get("/v1/operator/players?name=%25")).body.people).toEqual([]);
    expect((await u.op.get("/v1/operator/players")).body.people).toMatchObject([{ firstName: "Anders", home: "Riverside Courts", paused: false }]);
  });
});

describe("something's off (ticket 21)", () => {
  it("is a tap, tied to what they were looking at, and waits until it's handled", async () => {
    const t = await d.town("Ana"), [ana] = t.people, aboutReqId = ulid();
    expect((await ana.post("/v1/feedback", { category: "wrong_info", screen: "/match", aboutReqId })).body).toEqual({ say: "Thanks. A person will look at this." });
    const { items } = await d.queue(t, "feedback");
    expect(items).toMatchObject([{ title: "Something here is wrong", note: `Ana on /match, today, 10 am. Request ${aboutReqId}.` }]);
    await t.op.does(`feedback/${items[0].id}/handled`);
    expect((await d.queue(t, "feedback")).count).toBe(0);
    expect(said(await t.op.does(`feedback/${items[0].id}/handled`))).toBe("already_done");
  });
  it("takes only the choices given, and only so many in a day", async () => {
    const t = await d.town("Ana"), [ana] = t.people;
    for (const body of [{ category: "Ben is awful", screen: "/" }, { category: "other", screen: "/secret" }, { category: "other", screen: "/", aboutReqId: "call me on 212 555 0123" }]) expect(said(await ana.post("/v1/feedback", body))).toBe("bad_input");
    const all = []; for (let i = 0; i < 11; i++) all.push(said(await ana.post("/v1/feedback", { category: "other", screen: "/" })));
    expect(all).toEqual([...Array(10).fill("ok"), "too_often"]);
  });
});

describe("when the app breaks", () => {
  it("is told by anyone, signed in or not, with nothing in it that could reach a person", async () => {
    await h.sql`delete from client_error`;
    const message = "Bad value ana.b+c@mail.example.com or (212) 555-0123 or +1 212.555.0123 or ana%40mail.example.com at line 1024:33 in 45 ms";
    expect((await oops({ message, build: "b7", screen: "/times" })).status).toBe(200);
    expect(await h.sql`select message, build, screen, player_h from client_error`).toEqual([{ message: "Bad value [email] or [number] or [number] or [email] at line 1024:33 in 45 ms", build: "b7", screen: "/times", player_h: null }]);
  });
  it("still counts when the phone can't say where it was", async () => {
    await h.sql`delete from client_error`;
    expect((await oops({ message: "x", screen: "/who-knows", reqId: "nope" })).status).toBe(200);
    expect(await h.sql`select build, screen, about_req_id from client_error`).toEqual([{ build: "unknown", screen: "other", about_req_id: null }]);
    expect((await oops({ message: "x", build: "ana@mail.example.com" })).status).toBe(200);
    expect(await h.sql`select 1 from client_error where build = 'unknown'`).toHaveLength(2);
    expect(said(await oops({ message: "x".repeat(301) }))).toBe("bad_input");
  });
  it("can't be used to fill the database", async () => {
    await h.sql`delete from client_error`; await h.sql`update rate_bucket set tokens = 2 where bucket = 'oops'`;
    const all = []; for (let i = 0; i < 4; i++) all.push(said(await oops({ message: "x" })));
    expect(all).toEqual(["ok", "ok", "too_often", "too_often"]);
    expect(await h.sql`select 1 from client_error`).toHaveLength(2);
  });
});
