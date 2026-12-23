/** Whether it works, in numbers that say how sure they are (ticket 20 and stories 123 to 128). */
import { describe, expect, it } from "vitest";
import { harness, type Person } from "./harness.js";
import { desk, said } from "./ops.setup.js";

const h = await harness(), d = desk(h);
type Town = Awaited<ReturnType<typeof d.town>>;
const day = (n: number, hour = 15) => new Date(Date.parse("2026-12-22T00:00:00Z") + (n * 24 + hour) * 3_600_000);
const get = async (t: Town, path = `?marketId=${t.marketId}`) => (await t.op.get(`/v1/operator/metrics${path}`)).body;
const one = async (t: Town, id: string) => (await get(t)).metrics.find((m: any) => m.id === id);
/** Rows for a number to be made of, cheaper than fifty people doing the thing. */
const many = async (table: string, n: number, row: (i: number) => object) => { await h.sql`insert into ${h.sql(table)} ${h.sql(Array.from({ length: n }, (_, i) => row(i)) as never)}`; };
let batch = 0;
const crowd = async (t: Town, n: number, over: object = {}) => {
  const b = `${t.marketId}-${++batch}`;
  await many("player", n, (i) => ({ id: `${b}-p${i}`, auth_subject: `${b}-s${i}`, auth_provider: "email", market_id: t.marketId, home_facility_id: `${t.marketId}-river`, first_name: "Pat", band: "solid", adult_at: h.now, mu: 3.4, phi: 1, sigma: 0.06, seed_mu: 3.4, created_at: day(-60), ...over }));
  return (i: number) => ({ id: `${b}-p${i}`, name: "Pat" }) as Person;
};

describe("a number", () => {
  it("isn't shown until there are fifty behind it", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, offers = (n: number, state: string) => many("offer", n, (i) => ({ id: `${t.marketId}-${state}-${i}-${n}`, market_id: t.marketId, seeker_id: ana.id, candidate_id: ben.id, facility_id: `${t.marketId}-oak`,
      starts_at: day(-3), minutes: 90, score: 80, policy_version: 1, state, answer_by: day(-4), created_at: day(-10) }));
    await offers(30, "accepted"); await offers(12, "lapsed"); await offers(7, "declined"); await offers(20, "rejected");
    expect(await one(t, "offers_accepted")).toEqual({ id: "offers_accepted", title: "Offers accepted", means: expect.stringContaining("No and no answer both count as not."), n: 49, rate: null, low: null, high: null, say: "Not enough yet" });
    await offers(1, "lapsed");
    expect(await one(t, "offers_accepted")).toMatchObject({ n: 50, rate: 0.6, low: expect.closeTo(0.4618, 3), high: expect.closeTo(0.7239, 3), say: "60%, and very likely between 46% and 72%" });
  });
  it("is given for everything asked about, each with what it means", async () => {
    const t = await d.town("Ana"), { metrics } = await get(t);
    expect(metrics.map((m: any) => m.id)).toEqual(["first_week_match", "first_offer", "offers_accepted", "asks_accepted", "matches_confirmed", "matches_kept", "countersigned", "rematch", "no_offer", "messages_failed", "turns_understood", "support_minutes"]);
    for (const m of metrics) { expect(m.means).toMatch(/^[A-Z].*\.$/); expect(m.title.length).toBeGreaterThan(5); }
  });
  it("never counts a made-up Market, or shows itself to a Player", async () => {
    const t = await d.town("Ana"), fake = await d.town("Bot"), before = (await get(t, "")).metrics.find((m: any) => m.id === "messages_failed").n;
    await h.sql`update market set synthetic = true where id = ${fake.marketId}`;
    await many("notification_delivery", 60, (i) => ({ id: `${fake.marketId}-n${i}`, market_id: fake.marketId, player_id: fake.people[0].id, channel: "email", template: "still_free", params: h.sql.json({}), link: "/", state: "sent", next_try_at: h.now, origin_req_id: "r", created_at: day(-1) }));
    expect((await get(t, "")).metrics.find((m: any) => m.id === "messages_failed").n).toBe(before);
    expect((await one(fake, "messages_failed")).n).toBe(0);
    expect(said(await t.people[0].get("/v1/operator/metrics"))).toBe("not_operator");
  });
});

describe("what each one counts", () => {
  it("matches: agreed, confirmed, played, scored and played again", async () => {
    const t = await d.town("Ana", "Ben"), at = await crowd(t, 40), play = (i: number, over: object) => d.match(t, at(2 * i), at(2 * i + 1), { starts_at: day(-20), created_at: day(-25), ...over });
    const off = (reason: string, sure = true) => ({ state: "cancelled", cancelled_by: 0, cancel_reason: reason, closed_at: day(-21), ...(!sure && { b_confirmed_at: null }) });
    await play(0, {}); await play(1, { state: "confirmed" }); // both played
    await play(2, off("ill")); await play(3, off("rain")); await play(4, off("unconfirmed", false));
    await play(5, { state: "expired", a_confirmed_at: null, b_confirmed_at: null }); await play(6, { state: "declined", source: "rematch", a_confirmed_at: null, b_confirmed_at: null });
    await play(7, { ...off("withdrawn", false), a_confirmed_at: null }); await play(8, { source: "operator" }); await play(9, { state: "asked", a_confirmed_at: null, b_confirmed_at: null });
    const again = await play(10, { starts_at: day(-40), state: "confirmed" }); await play(10, { starts_at: day(-15) }); await play(11, { starts_at: day(-40), state: "confirmed" }); await play(11, { starts_at: day(-5) });
    await play(13, { state: "cancelled", resolution: "voided", closed_at: day(-19) }); // nobody could say who came
    const sent = (match_id: string, side: 0 | 1, digest: string, received_at: Date) => h.sql`insert into attestation ${h.sql({ id: `${match_id}-${side}`, match_id, side, player_id: at(20 + side).id, report: h.sql.json({ outcome: "completed", sets: [[6, 4], [6, 3]] }) as never, canon: 1, digest, received_at })}`;
    const late = await play(12, { starts_at: day(-40), state: "awaiting_countersign" });
    await sent(again, 0, "x", day(-39)); await sent(again, 1, "x", day(-35)); await sent(late, 0, "x", day(-39)); await sent(late, 1, "x", day(-31));
    const n = async (id: string) => (await one(t, id)).n as number;
    expect({ asks: await n("asks_accepted"), confirmed: await n("matches_confirmed"), kept: await n("matches_kept"), scores: await n("countersigned"), rematch: await n("rematch") })
      .toEqual({ asks: 13, confirmed: 12, kept: 9, scores: 2, rematch: 3 });
  });
  it("gets each share right once there are enough", async () => {
    const t = await d.town("Ana", "Ben"), at = await crowd(t, 120, { created_at: day(-30) }), sql = h.sql;
    // Sixty pairs: 45 play in their first week, 15 only later. Forty of the first lot agree their score within a week.
    const ids = await Promise.all(Array.from({ length: 60 }, (_, i) => d.match(t, at(2 * i), at(2 * i + 1), { starts_at: day(i < 45 ? -26 : -18), state: i < 45 ? "confirmed" : "cancelled", ...(i >= 45 && { cancelled_by: 1, cancel_reason: "ill", closed_at: day(-19) }), created_at: day(-28) })));
    await many("attestation", 60, (i) => ({ id: `${ids[i]}-0`, match_id: ids[i], side: 0, player_id: at(2 * i).id, report: sql.json({}), canon: 1, digest: "x", received_at: day(-25) }));
    await many("attestation", 40, (i) => ({ id: `${ids[i]}-1`, match_id: ids[i], side: 1, player_id: at(2 * i + 1).id, report: sql.json({}), canon: 1, digest: "x", received_at: day(-20) }));
    expect(await one(t, "first_week_match")).toMatchObject({ n: 120, rate: 0.75 });
    expect(await one(t, "matches_kept")).toMatchObject({ n: 60, rate: 0.75 });
    expect((await one(t, "countersigned")).rate).toBeCloseTo(40 / 60, 9);
  });
  it("asks, confirming and rematches too, leaving out a match they still disagree happened", async () => {
    const t = await d.town("Ana", "Ben"), at = await crowd(t, 120), pair = async (i: number, over: Record<string, unknown>) => d.match(t, at(2 * i), at(2 * i + 1), over);
    // Sixty pairs played long ago. Thirty met again inside a month, ten later than that, five may not have met again at all.
    for (let i = 0; i < 60; i++) await pair(i, { starts_at: day(-50), created_at: day(-55), state: "confirmed" });
    for (let i = 0; i < 40; i++) await pair(i, { starts_at: day(i < 30 ? -30 : -5), created_at: day(-32), state: "confirmed" });
    for (let i = 40; i < 45; i++) await h.sql`insert into no_show ${h.sql({ match_id: await pair(i, { starts_at: day(-25), created_at: day(-32) }), accused_id: at(2 * i).id, reporter_id: at(2 * i + 1).id, state: "contested", reported_at: day(-25), counts_at: day(-22) })}`;
    for (let i = 45; i < 60; i++) await pair(i, i < 55 ? { starts_at: day(-25), created_at: day(-32), state: "declined", a_confirmed_at: null, b_confirmed_at: null } : { starts_at: day(-25), created_at: day(-32), state: "cancelled", cancel_reason: "unconfirmed", b_confirmed_at: null, closed_at: day(-26) });
    expect(await one(t, "rematch")).toMatchObject({ n: 60, rate: 0.5 });
    expect((await one(t, "asks_accepted")).rate).toBeCloseTo(110 / 120, 9);
    expect((await one(t, "matches_confirmed")).rate).toBeCloseTo(105 / 110, 9);
    expect(await one(t, "matches_kept")).toMatchObject({ n: 100, rate: 1 });
  });
  it("Offers: how soon the first came, and who had none this week", async () => {
    const t = await d.town("Ana", "Ben"), at = await crowd(t, 60), [ana] = t.people;
    await many("availability", 60, (i) => ({ id: `${t.marketId}-a${i}`, player_id: at(i).id, weekday: 6, from_minute: 480, to_minute: 720, created_at: day(-30) }));
    const event = (type: string, i: number, when: Date, offer_id: string | null) => ({ id: `${t.marketId}-${type}-${i}`, at: when, type, market_id: t.marketId, player_id: at(i).id, offer_id, req_id: "r", policy_version: 1, props: h.sql.json({}) });
    await many("domain_event", 60, (i) => event("availability_saved", i, day(-30), null));
    // Forty within the day, ten a day too late, ten never.
    await many("offer", 50, (i) => ({ id: `${t.marketId}-o${i}`, market_id: t.marketId, seeker_id: at(i).id, candidate_id: ana.id, facility_id: `${t.marketId}-oak`, starts_at: day(-27), minutes: 90, score: 80, policy_version: 1, state: "declined", answer_by: day(-28), created_at: day(-30) }));
    await many("domain_event", 50, (i) => event("offer_released", i, day(i < 40 ? -30 : -25, 16), `${t.marketId}-o${i}`));
    await many("offer", 12, (i) => ({ id: `${t.marketId}-w${i}`, market_id: t.marketId, seeker_id: at(i).id, candidate_id: ana.id, facility_id: `${t.marketId}-oak`, starts_at: day(2), minutes: 90, score: 80, policy_version: 1, state: "live", answer_by: day(1), created_at: day(-1) }));
    expect((await one(t, "first_offer")).rate).toBeCloseTo(40 / 60, 9);
    expect(await one(t, "no_offer")).toMatchObject({ n: 60, rate: 0.8 });
    expect((await d.queue(t, "no_offer")).count).toBe(48);
  });
  it("words said out loud, messages, and the Operator's own time", async () => {
    const t = await d.town("Ana"), at = await crowd(t, 60);
    const turn = (n: number, heard_as: string, typed: boolean) => many("domain_event", n, (i) => ({ id: `${t.marketId}-${heard_as}-${typed}-${i}`, at: day(-2), type: "turn_taken", market_id: t.marketId, player_id: at(i).id, req_id: "r", policy_version: 1, props: h.sql.json({ heard_as, typed }) }));
    await turn(54, "find", false); await turn(6, "unknown", false); await turn(30, "unknown", true);
    const message = (n: number, state: string) => many("notification_delivery", n, (i) => ({ id: `${t.marketId}-${state}${i}`, market_id: t.marketId, player_id: at(i).id, channel: "email", template: "still_free", params: h.sql.json({}), link: "/", state, next_try_at: h.now, origin_req_id: "r", created_at: day(-1) }));
    await message(48, "sent"); await message(2, "failed"); await message(9, "queued");
    await many("support_minutes", 2, (i) => ({ id: `${t.marketId}-s${i}`, market_id: t.marketId, operator_subject: "x", player_id: null, cause: "court", capability: "edit_court", seconds: 900, at: day(i ? -40 : -3) }));
    expect(await one(t, "turns_understood")).toMatchObject({ n: 60, rate: 0.9 });
    expect(await one(t, "messages_failed")).toMatchObject({ n: 50, rate: 0.04 });
    // Fifteen minutes in the last month, over the 54 people who spoke and Ana, who joined.
    const m = await one(t, "support_minutes"); expect(m).toMatchObject({ n: 55, low: null, say: "0.3 minutes" }); expect(m.rate).toBeCloseTo(15 / 55, 9);
  });
});

describe("experiments", () => {
  const plan = (key: string, over: object = {}) => ({ key, arms: ["plain", "warm"], startsAt: "2026-12-23T15:00:00Z", endsAt: "2027-02-23T15:00:00Z", ...over });
  it("need eight Markets, run one at a time, and always put a Market in the same arm", async () => {
    const t = await d.town("Ana");
    await h.sql`update market set synthetic = id <> ${t.marketId}`;
    const few = await t.op.does("experiments", plan("tone")); expect([said(few), few.body.error.detail]).toEqual(["too_few_markets", { markets: 1 }]);
    for (let i = 0; i < 7; i++) await d.town();
    const made = await t.op.does("experiments", plan("tone")), arms = made.body.arms as Array<{ arm: string; markets: string[] }>;
    expect(arms.map((a) => a.arm)).toEqual(["plain", "warm"]); expect(arms.flatMap((a) => a.markets)).toHaveLength(8);
    expect(said(await t.op.does("experiments", plan("tone")))).toBe("already_done");
    expect(said(await t.op.does("experiments", plan("length")))).toBe("experiment_running");
    expect(said(await t.op.does("experiments", plan("length", { startsAt: "2026-12-01T15:00:00Z", endsAt: "2026-12-02T15:00:00Z" })))).toBe("bad_input");
    expect(said(await t.op.does("experiments", plan("length", { startsAt: "2027-02-23T15:00:00Z", endsAt: "2027-03-23T15:00:00Z" })))).toBe("ok");
    h.setTime("2026-12-28T15:00:00Z");
    const mine = arms.find((a) => a.markets.includes(t.marketId))!.arm;
    expect((await t.op.get("/v1/operator/market")).body.experiments).toEqual([{ key: "tone", arm: mine }]);
    const [e] = (await get(t, "")).experiments; h.setTime("2026-12-22T15:00:00Z");
    expect(e).toMatchObject({ key: "tone", arms: arms.map((a) => ({ arm: a.arm, markets: a.markets.length })) });
    expect(e.arms[0].metrics[0]).toMatchObject({ id: "first_week_match", say: "Not enough yet" });
  });
});

describe("what we learned", () => {
  it("is kept with the settings before and after it", async () => {
    const t = await d.town("Ana"), l = { question: "Do shorter asks get more yeses?", policyBefore: 1, policyAfter: 1, n: 212, effect: "8 points more", decision: "Keep it", savedQuery: "select 1" };
    expect(said(await t.op.does("learnings", { ...l, policyAfter: 77 }))).toBe("bad_input");
    const { body } = await t.op.does("learnings", l);
    expect((await t.op.get("/v1/operator/learnings")).body.learnings).toEqual([{ ...l, id: body.id, when: "today, 10 am" }]);
  });
});
