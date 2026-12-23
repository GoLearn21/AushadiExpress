import { TOTAL_SLOTS, dayOf, minuteOf, slotOf, slots, union, window, type Mask } from "@rally/domain/availability";
import { describe, expect, it } from "vitest";
import type { PlayerCtx } from "../src/capability.js";
import { TUESDAY, harness, type Person } from "./harness.js";
import { DEFAULTS } from "../src/policy.js";
import { addSpoken, freeOf } from "../src/services/availability.js";

const h = await harness();
await h.market();

let id = 0;
type Row = { weekday?: number; on_date?: string; from: number; to: number; strength?: string };
const free = (playerId: string, ...rows: Row[]) => h.sql`insert into availability ${h.sql(rows.map((r) => ({
  id: `a${++id}`, player_id: playerId, weekday: r.weekday ?? null, on_date: r.on_date ?? null, from_minute: r.from, to_minute: r.to, strength: r.strength ?? "preferred", created_at: h.now })))}`;
/** People who only exist to be counted. */
async function crowd(n: number, marketId: string, over: Record<string, unknown>, ...rows: Row[]) {
  const people = Array.from({ length: n }, () => ({ id: `c${++id}`, auth_provider: "x", auth_subject: `c${id}`, market_id: marketId, home_facility_id: `${marketId}-river`, first_name: "Cy", adult_at: h.now,
    band: "solid", mu: 3.4, phi: 0.5, sigma: 0.06, seed_mu: 3.4, matches_counted: 5, created_at: h.now, ...over }));
  await h.sql`insert into player ${h.sql(people as any)}`;
  for (const p of people) await free(p.id, ...rows);
  return people.map((p) => p.id);
}
/** What talking to Rally does: the same service, as this Player, in one transaction. */
const say = (p: Person, mask: Mask) => h.sql.begin(async (sql) => {
  const [me] = await sql`select * from player where id = ${p.id}`, [market] = await sql`select * from market where id = ${me!.market_id}`;
  await addSpoken({ sql, now: h.now, reqId: "r", policy: { ...DEFAULTS, version: 1 }, source: "talk", playerId: p.id, marketId: market!.id, deps: h.deps, me, market } as unknown as PlayerCtx, mask);
});
const on = (body: any) => body.chips.flatMap((c: any) => c.parts ?? [c]).filter((c: any) => c.on).map((c: any) => c.id);

describe("my times (stories 12 to 14, 18)", () => {
  it("offers six chips with two already picked, weekday evenings as one that opens into four", async () => {
    const ada = await h.player("Ada"), { body } = await ada.get("/v1/times");
    expect(body.saved).toBe(false);
    expect(body.chips.map((c: any) => c.label)).toEqual(["Weekday evenings", "Friday evening", "Saturday morning", "Saturday afternoon", "Sunday morning", "Sunday afternoon"]);
    expect(body.chips[0].parts.map((c: any) => c.label)).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday"]);
    expect(on(body)).toEqual(["sat_morning", "sun_morning"]);
    expect(body.flexible).toBe(false);
  });
  it("keeps exactly what was picked, each one on its own", async () => {
    const ada = await h.player("Ada");
    const { body } = await ada.post("/v1/times", { on: ["wed_evening", "sat_morning"], flexible: true });
    expect(body).toEqual((await ada.get("/v1/times")).body);
    expect([body.saved, on(body), body.flexible, body.chips[0].on]).toEqual([true, ["wed_evening", "sat_morning"], true, false]);
    const all = await ada.post("/v1/times", { on: ["mon_evening", "tue_evening", "wed_evening", "thu_evening"], flexible: false });
    expect([all.body.chips[0].on, on(all.body), all.body.flexible]).toEqual([true, ["mon_evening", "tue_evening", "wed_evening", "thu_evening"], false]);
    expect((await h.events("availability_saved")).filter((e) => e.player_id === ada.id).map((e) => e.props)).toEqual([{ source: "chips", windows: 2 }, { source: "chips", windows: 4 }]);
  });
  it("does not know any other chip", async () => {
    expect((await (await h.player("Ada")).post("/v1/times", { on: ["any_time"], flexible: false })).body.error.code).toBe("bad_input");
  });
});

describe("times said out loud", () => {
  it("adds them to what was there, joins what overlaps, and shows what no chip covers", async () => {
    const ada = await h.player("Ada");
    await ada.post("/v1/times", { on: ["sat_morning"], flexible: false });
    // "Saturdays 10 to 1", and this Thursday evening until 9.
    await say(ada, union([4, 11, 18].map((d) => window(d, 600, 780))) | window(2, 1080, 1260));
    const { body } = await ada.get("/v1/times");
    expect(on(body)).toEqual(["sat_morning"]);
    expect(body.also).toEqual([{ id: "6:720-780", words: "Saturdays, 12 pm to 1 pm" }, { id: "2026-12-24:1080-1260", words: "Thursday, December 24, 6 pm to 9 pm" }]);
    expect(await h.sql`select weekday, on_date::text, from_minute, to_minute, strength from availability where player_id = ${ada.id} order by weekday`).toEqual([
      { weekday: 6, on_date: null, from_minute: 480, to_minute: 780, strength: "preferred" }, { weekday: null, on_date: "2026-12-24", from_minute: 1080, to_minute: 1260, strength: "preferred" }]);
  });
  it("stay when chips change, until they are taken off", async () => {
    const ada = await h.player("Ada");
    await say(ada, union([4, 11, 18].map((d) => window(d, 540, 660))));
    const kept = await ada.post("/v1/times", { on: ["sun_morning"], flexible: false });
    expect([on(kept.body), kept.body.also.map((a: any) => a.id)]).toEqual([["sun_morning"], ["6:540-660"]]);
    const gone = await ada.post("/v1/times", { on: ["sun_morning"], flexible: false, drop: ["6:540-660"] });
    expect(gone.body.also).toEqual([]);
  });
  it("two at once both count", async () => {
    const ada = await h.player("Ada");
    await Promise.all([say(ada, window(2, 1080, 1260)), say(ada, window(3, 1080, 1260))]);
    expect((await ada.get("/v1/times")).body.also).toHaveLength(2);
  });
});

describe("the next three weeks (story 19)", () => {
  it("is what they declared, on the Market's clock, less what has already gone today", async () => {
    const [ada, bo, cy] = [await h.player("Ada"), await h.player("Bo"), await h.player("Cy")];
    await free(ada.id, { weekday: 2, from: 480, to: 720 }, { weekday: 6, from: 480, to: 720, strength: "hard" }, { on_date: "2026-12-20", from: 480, to: 720 });
    await free(bo.id, { on_date: "2026-12-23", from: 480, to: 1260, strength: "soft" });
    h.setTime("2026-12-22T15:10:00Z"); // 10:10 am
    const got = await freeOf({ sql: h.sql, now: h.now, policy: DEFAULTS } as any, [ada.id, bo.id, cy.id], "America/New_York");
    h.setTime(TUESDAY);
    expect([...got.keys()].sort()).toEqual([ada.id, bo.id].sort());
    const a = got.get(ada.id)!;
    expect(slots(a.free & window(0, 0, 1440)).map(minuteOf)).toEqual([630, 660, 690]);
    expect([...new Set(slots(a.free).map(dayOf))]).toEqual([0, 4, 7, 11, 14, 18]);
    // Could play is not the same as wants to.
    expect([...new Set(slots(a.preferred).map(dayOf))]).toEqual([0, 7, 14]);
    // "With a day's notice": nothing before 10:10 tomorrow.
    expect([slots(got.get(bo.id)!.free)[0], got.get(bo.id)!.preferred]).toEqual([slotOf(1, 630), 0n]);
    expect(a.free < 1n << BigInt(TOTAL_SLOTS)).toBe(true);
  });
});

describe("how many people that reaches (stories 15, 16)", () => {
  it("says about how many, and nothing it cannot back", async () => {
    await h.market("big");
    await crowd(13, "big", {}, { weekday: 6, from: 480, to: 720 });
    const ada = await h.player("Ada", { marketId: "big" });
    const pick = async (...on: string[]) => (await ada.post("/v1/times", { on, flexible: false })).body.people;
    expect(await pick("sat_morning")).toEqual({ about: 15, meter: true, say: "About 15 players share your times." });
    // Someone free for only an hour of it, too far off in level, blocked, paused, or pretend does not count.
    await crowd(1, "big", {}, { weekday: 6, from: 420, to: 540 });
    await crowd(1, "big", { mu: 5.4 }, { weekday: 6, from: 480, to: 720 });
    await crowd(1, "big", { paused_at: h.now }, { weekday: 6, from: 480, to: 720 });
    await crowd(1, "big", { synthetic: true }, { weekday: 6, from: 480, to: 720 });
    const [gone, stays] = await crowd(2, "big", {}, { weekday: 6, from: 480, to: 720 });
    await h.sql`insert into block values (${gone!}, ${ada.id}, ${h.now})`;
    expect((await pick("sat_morning")).about).toBe(15); // 14
    await h.sql`delete from availability where player_id = ${stays!}`;
    expect(await pick("sun_morning")).toEqual({ about: null, meter: true, say: "Rally is still filling up here. Every extra time helps." });
    await crowd(17, "big", {}, { weekday: 0, from: 480, to: 720 });
    expect(await pick("sat_morning", "sun_morning")).toEqual({ about: 30, meter: false, say: "About 30 players share your times." });
  });
  it("tells someone with one time what it costs, and the one addition that helps most", async () => {
    await h.market("few");
    await crowd(2, "few", {}, { weekday: 6, from: 480, to: 720 }, { weekday: 0, from: 480, to: 720 });
    await crowd(4, "few", {}, { weekday: 3, from: 1080, to: 1260 });
    await crowd(3, "few", {}, { weekday: 0, from: 720, to: 1020 });
    const ada = await h.player("Ada", { marketId: "few" });
    const { body } = await ada.post("/v1/times", { on: ["sat_morning"], flexible: false });
    expect(body.oneTime).toEqual({ add: "wed_evening", say: "With one time a week, matches come slowly. Adding Wednesday evening helps the most." });
    await crowd(12, "few", {}, { weekday: 3, from: 1080, to: 1260 });
    expect((await ada.get("/v1/times")).body.oneTime.say).toBe("With one time a week, matches come slowly. Adding Wednesday evening reaches about 15 more players.");
    expect((await ada.post("/v1/times", { on: ["sat_morning", "wed_evening"], flexible: false })).body.oneTime).toBeNull();
  });
});

describe("still free? (story 17)", () => {
  it("asks once after ten days, and a tap starts the ten days again", async () => {
    await h.market("old");
    const [ada, bo] = [await h.player("Ada", { marketId: "old" }), await h.player("Bo", { marketId: "old" })];
    await ada.post("/v1/times", { on: ["sat_morning"], flexible: false });
    h.setTime("2027-01-01T14:59:00Z");
    expect(await h.runJob("availability_stale", "old")).toBe(0);
    h.setTime("2027-01-01T15:00:00Z");
    expect(await h.runJob("availability_stale", "old")).toBe(1);
    h.setTime("2027-01-02T15:00:00Z");
    expect(await h.runJob("availability_stale", "old")).toBe(0);
    expect((await h.messages(ada.id)).map((m) => [m.template, m.link])).toEqual([["still_free", "/times"]]);
    expect(await h.messages(bo.id)).toEqual([]);
    expect((await h.events("availability_went_stale")).map((e) => e.player_id)).toEqual([ada.id]);
    expect((await ada.get("/v1/times")).body.stale).toBe(true);

    expect((await ada.post("/v1/times/confirm")).status).toBe(200);
    expect((await ada.get("/v1/times")).body.stale).toBe(false);
    expect((await h.events("availability_confirmed")).length).toBe(1);
    h.setTime("2027-01-12T15:00:00Z");
    expect(await h.runJob("availability_stale", "old")).toBe(1);
    expect((await h.messages(ada.id)).length).toBe(2);
    h.setTime(TUESDAY);
  });
  it("is not asked about days that have gone", async () => {
    await h.market("past");
    const ada = await h.player("Ada", { marketId: "past" });
    await say(ada, window(2, 1080, 1260)); // This Thursday
    h.setTime("2027-01-02T15:00:00Z");
    expect(await h.runJob("availability_stale", "past")).toBe(0);
    expect(await h.messages(ada.id)).toEqual([]);
    expect((await ada.post("/v1/times/confirm")).body.error.code).toBe("not_yet");
    h.setTime(TUESDAY);
  });
  it("has nothing to confirm for someone who never said", async () => {
    expect((await (await h.player("Ada")).post("/v1/times/confirm")).body.error.code).toBe("not_yet");
  });
});
