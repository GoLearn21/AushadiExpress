/** The day itself, moving a match, and someone not coming (tickets 12, 16, 29). */
import { describe, expect, it } from "vitest";
import { harness, TUESDAY, type Person } from "./harness.js";
import { said, scene } from "./matches.setup.js";

const rain = new Map<string, number | null>(), looked: string[] = [];
const h = await harness({ weather: { chanceOfRain: async (_lat, _lon, at) => { looked.push(at.toISOString()); return rain.get(at.toISOString()) ?? null; } } });
const { town, match, row, outcome, told } = scene(h);

/** Free every Saturday and Sunday, 9 to 1, unless told otherwise. */
const free = (p: Person, windows: Array<[number, number, number]> = [[6, 540, 780], [0, 540, 780]]) =>
  h.sql`insert into availability ${h.sql(windows.map(([weekday, from_minute, to_minute], i) => ({ id: `${p.id}-${weekday}-${i}`, player_id: p.id, weekday, from_minute, to_minute, created_at: h.now })))}`;
const SUN_10AM = "2026-12-27T15:00:00.000Z";

describe("on the day", () => {
  it("'I'm here' works from an hour before until the end", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo), here = `/v1/matches/${id}/here`;
    h.setTime("2026-12-26T13:59:00Z");
    expect(said(await ada.post(here))).toBe("not_yet");
    h.setTime("2026-12-26T14:00:00Z");
    expect((await ada.post(here)).body.here).toEqual({ mine: true, theirs: false });
    expect((await bo.get(`/v1/matches/${id}`)).body.here).toEqual({ mine: false, theirs: true });
    expect((await h.events("arrived")).at(-1)).toMatchObject({ match_id: id, player_id: ada.id });
    h.setTime("2026-12-26T16:30:00Z");
    expect(said(await bo.post(here))).toBe("too_late");
    h.setTime(TUESDAY);
  });
  it("running late is passed on, that day only, and not twice", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo), late = `/v1/matches/${id}/late`;
    expect(said(await ada.post(late, { minutes: 10 }))).toBe("not_yet");
    h.setTime("2026-12-26T14:45:00Z");
    await ada.post(late, { minutes: 10 }); await ada.post(late, { minutes: 10 }); await ada.post(late);
    expect((await h.messages(bo.id)).map((m) => [m.template, m.params.minutes, m.urgent])).toEqual([["running_late", 10, true], ["running_late", 0, true]]);
    h.setTime("2026-12-26T16:30:00Z");
    expect(said(await ada.post(late))).toBe("too_late");
    h.setTime(TUESDAY);
  });
  it("can still be said after midnight, but not forty times", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { starts_at: "2026-12-27T04:30:00Z" }), late = `/v1/matches/${id}/late`; // Saturday 11:30 pm
    h.setTime("2026-12-27T05:05:00Z");
    expect(await Promise.all([10, 11, 12].map((minutes) => ada.post(late, { minutes }).then(said)))).toEqual(["ok", "ok", "ok"]);
    expect(said(await ada.post(late, { minutes: 13 }))).toBe("too_often");
    expect(await told(bo)).toHaveLength(3);
    expect(said(await bo.post(late, { minutes: 5 }))).toBe("ok");
    h.setTime(TUESDAY);
  });
  it("a taken court moves the match to the nearest one that works, and tells the other", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo), evening = await match(ada, bo, { starts_at: "2026-12-27T00:00:00Z" }), river = `${marketId}-river`;
    h.setTime("2026-12-26T14:50:00Z");
    expect((await ada.post(`/v1/matches/${id}/move-court`, { from: river })).body.court).toEqual({ id: `${marketId}-oak`, name: "Oak Hill Park", meetAt: "the main gate" });
    expect((await h.messages(bo.id)).map((m) => [m.template, m.params])).toEqual([["court_moved", { name: "Ada", court: "Oak Hill Park", meet: "the main gate" }]]);
    await h.sql`update facility set active = false where id = ${`${marketId}-oak`}`;
    // At 7 pm only Northside is left, and it has no lights.
    expect(said(await ada.post(`/v1/matches/${evening}/move-court`, { from: river }))).toBe("no_other_court");
    h.setTime(TUESDAY);
  });
  it("both saying the court is taken moves it once, and never back to a court found taken", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo), [river, oak, north] = ["river", "oak", "north"].map((x) => `${marketId}-${x}`), move = `/v1/matches/${id}/move-court`;
    h.setTime("2026-12-26T14:50:00Z");
    expect((await Promise.all([ada, bo].map((p) => p.post(move, { from: river })))).map((r) => r.body.court?.id)).toEqual([oak, oak]);
    expect([...await told(ada), ...await told(bo)]).toEqual(["court_moved"]);
    expect((await bo.post(move, { from: oak })).body.court.id).toBe(north);
    expect(said(await ada.post(move, { from: north }))).toBe("no_other_court");
    h.setTime(TUESDAY);
  });
  it("likely rain is mentioned once, twelve hours before", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    rain.set("2026-12-26T15:00:00.000Z", 60); rain.set("2026-12-26T15:30:00.000Z", 59);
    const wet = await match(ada, bo), dry = await match(ada, bo, { starts_at: "2026-12-26T15:30:00Z" });
    h.setTime("2026-12-26T02:50:00Z");
    expect(await h.runJob("weather_check", marketId)).toBe(0);
    expect(looked).toEqual([]);
    h.setTime("2026-12-26T03:00:00Z");
    expect(await h.runJob("weather_check", marketId)).toBe(1);
    h.setTime("2026-12-26T03:30:00Z");
    expect(await h.runJob("weather_check", marketId)).toBe(0);
    expect(looked).toEqual(["2026-12-26T15:00:00.000Z", "2026-12-26T15:30:00.000Z"]);
    expect((await h.messages(ada.id)).map((m) => [m.template, m.params, m.link])).toEqual([["rain_likely", { name: "Bo", when: "tomorrow, 10 am" }, `/match/${wet}`]]);
    expect(await told(bo)).toEqual(["rain_likely"]);
    expect((await row(dry)).state).toBe("scheduled");
    h.setTime(TUESDAY);
  });
  it("rain nobody could tell us about at first is asked about again", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await match(ada, bo, { starts_at: "2026-12-26T16:00:00Z" });
    h.setTime("2026-12-26T04:00:00Z");
    expect(await h.runJob("weather_check", marketId)).toBe(0);
    rain.set("2026-12-26T16:00:00.000Z", 90);
    h.setTime("2026-12-26T04:10:00Z");
    expect(await h.runJob("weather_check", marketId)).toBe(1);
    expect(await told(ada)).toEqual(["rain_likely"]);
    h.setTime(TUESDAY);
  });
  it("just hitting asks nobody for a score afterwards", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { kind: "hit" });
    h.setTime("2026-12-26T16:30:00Z");
    expect((await ada.get("/v1/matches")).body).toMatchObject({ awaitingScore: [{ id, note: "Just a hit, so there's no score to send.", actions: ["no_show", "report_player"] }] });
    h.setTime(TUESDAY);
  });
});

describe("someone didn't come", () => {
  it("can be said from twenty minutes in until two days after", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo), say = `/v1/matches/${id}/no-show`;
    h.setTime("2026-12-26T15:19:00Z");
    expect(said(await ada.post(say))).toBe("not_yet");
    h.setTime("2026-12-28T15:01:00Z");
    expect(said(await ada.post(say))).toBe("too_late");
    h.setTime("2026-12-26T15:20:00Z");
    expect((await ada.post(say)).body).toMatchObject({ status: "under_review", phone: null });
    expect(said(await ada.post(say))).toBe("already_done");
    expect((await bo.get("/v1/matches")).body.waitingOnMe[0]).toMatchObject({ status: "did_you_miss_it", note: "Ada says you weren't there. If that's wrong, tell us by Tuesday, 10:20 am." });
    expect((await bo.get(`/v1/matches/${id}`)).body.actions).toContain("contest");
    h.setTime(TUESDAY);
  });
  it("one tap contests it: nothing counts, and a person is asked", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:30:00Z");
    await ada.post(`/v1/matches/${id}/no-show`);
    expect(said(await ada.post(`/v1/matches/${id}/contest`))).toBe("not_found");
    expect((await bo.post(`/v1/matches/${id}/contest`)).body.status).toBe("under_review");
    expect(said(await bo.post(`/v1/matches/${id}/contest`))).toBe("already_done");
    h.setTime("2026-12-30T15:30:00Z");
    expect(await h.runJob("no_show_counts", marketId)).toBe(0);
    expect([(await outcome(id, ada))!.outcome, (await outcome(id, bo))!.outcome]).toEqual(["unresolved", "unresolved"]);
    expect((await h.messages("operator")).filter((m) => m.params.match === id).map((m) => m.template)).toEqual(["op_no_show"]);
    h.setTime(TUESDAY);
  });
  it("doesn't count once the one who reported it sends a score, which says they played", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T16:00:00Z");
    await ada.post(`/v1/matches/${id}/no-show`);
    expect(said(await ada.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 0], [6, 0]] } }))).toBe("ok");
    h.setTime("2026-12-29T16:00:00Z"); // 72 hours
    expect(await h.runJob("no_show_counts", marketId)).toBe(0);
    expect((await outcome(id, bo))!.outcome).toBe("unresolved");
    h.setTime(TUESDAY);
  });
  it("can't be contested once the 72 hours are up, even before the clock has noticed", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:30:00Z");
    await ada.post(`/v1/matches/${id}/no-show`);
    h.setTime("2026-12-29T15:30:00Z");
    expect(said(await bo.post(`/v1/matches/${id}/contest`))).toBe("too_late");
    h.setTime(TUESDAY);
  });
  it("'I'm here' is an answer already, before the report or after it", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const before = await match(ada, bo), after = await match(ada, bo, { starts_at: "2026-12-26T18:00:00Z" });
    const state = async (id: string) => (await h.sql`select state from no_show where match_id = ${id}`).map((x) => x.state);
    h.setTime("2026-12-26T15:05:00Z");
    await bo.post(`/v1/matches/${before}/here`);
    h.setTime("2026-12-26T15:30:00Z");
    await ada.post(`/v1/matches/${before}/no-show`);
    expect([await state(before), await told(bo)]).toEqual([["contested"], []]);
    h.setTime("2026-12-26T18:30:00Z");
    await ada.post(`/v1/matches/${after}/no-show`);
    await bo.post(`/v1/matches/${after}/here`);
    expect(await state(after)).toEqual(["contested"]);
    h.setTime(TUESDAY);
  });
  it("each saying it of the other settles nothing", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:30:00Z");
    expect((await Promise.all([ada, bo].map((p) => p.post(`/v1/matches/${id}/no-show`)))).map(said)).toEqual(["ok", "ok"]);
    expect((await h.sql`select state from no_show where match_id = ${id}`).map((x) => x.state)).toEqual(["contested", "contested"]);
    h.setTime(TUESDAY);
  });
  it("a score from the one said not to have come is never settled by silence: it counts for nobody", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:30:00Z");
    await ada.post(`/v1/matches/${id}/no-show`);
    h.setTime("2026-12-26T17:00:00Z");
    expect(said(await bo.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 0], [6, 0]] } }))).toBe("ok");
    h.setTime("2027-01-02T17:00:00Z");
    expect(await h.runJob("score_auto_confirm", marketId)).toBe(1);
    expect(await row(id)).toMatchObject({ state: "cancelled", resolution: "voided", result: null, rating_weight: 0 });
    expect([(await outcome(id, ada))!.outcome, (await outcome(id, bo))!.outcome]).toEqual(["unresolved", "unresolved"]);
    expect((await ada.get(`/v1/matches/${id}`)).body.headline).toBe("This one didn't happen");
    h.setTime(TUESDAY);
  });
  it("is dropped if they have since sent a score", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:30:00Z");
    await ada.post(`/v1/matches/${id}/no-show`);
    await h.sql`update match set state = 'confirmed' where id = ${id}`;
    h.setTime("2026-12-29T15:30:00Z");
    await h.runJob("no_show_counts", marketId);
    expect((await h.sql`select state from no_show where match_id = ${id}`)[0]!.state).toBe("dropped");
    expect(await outcome(id, bo)).toBeUndefined();
    h.setTime(TUESDAY);
  });
});

describe("another time", () => {
  it("offers up to three that suit both, on different days", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    await free(ada); await free(bo, [[0, 540, 780], [6, 600, 720]]);
    const id = await match(ada, bo), times = async () => (await ada.get(`/v1/matches/${id}/times`)).body.times.map((t: any) => t.words);
    expect(await times()).toEqual(["Saturday, 10:30 am", "Sunday, 10 am", "Saturday next week, 10 am"]);
    await match(bo, cy, { starts_at: SUN_10AM });
    expect(await times()).toEqual(["Saturday, 10:30 am", "Saturday next week, 10 am", "Sunday next week, 10 am"]);
    await h.sql`insert into block values (${bo.id}, ${ada.id}, now())`;
    expect(await times()).toEqual([]);
  });
  it("after a match, has one ready to ask for: the same time next week if they can, or the nearest", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await free(ada); await free(bo);
    const id = await match(ada, bo), again = async () => (await ada.get(`/v1/matches/${id}/times`)).body.again;
    h.setTime("2026-12-26T17:00:00Z");
    expect(await again()).toEqual({ startsAt: "2027-01-02T15:00:00.000Z", words: "Saturday next week, 10 am", say: "Same time next Saturday?" });
    await h.sql`update availability set from_minute = 660 where player_id = ${bo.id} and weekday = 6`;
    expect(await again()).toEqual({ startsAt: SUN_10AM, words: "tomorrow, 10 am", say: "Same time tomorrow?" });
    await h.sql`delete from availability where player_id = ${bo.id} and weekday = 0`;
    expect(await again()).toMatchObject({ words: "Saturday next week, 11 am", say: "How about Saturday next week, 11 am?" });
    await h.sql`delete from availability where player_id = ${bo.id}`;
    expect(await again()).toBeNull();
    h.setTime(TUESDAY);
  });
  it("yes moves the match and starts confirming again", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await free(ada); await free(bo);
    const id = await match(ada, bo, { a_confirmed_at: h.now }), move = `/v1/matches/${id}/reschedule`;
    expect((await ada.post(move, { startsAt: SUN_10AM })).body.newTime).toMatchObject({ words: "Sunday, 10 am", mine: true });
    expect((await h.messages(bo.id)).map((m) => [m.template, m.params.when])).toEqual([["new_time", "Sunday, 10 am"]]);
    expect(said(await ada.post(`${move}/answer`, { answer: "accept" }))).toBe("not_your_turn");
    expect((await bo.post(`${move}/answer`, { answer: "accept" })).body).toMatchObject({ status: "on", when: { words: "Sunday, 10 am" }, confirm: { mine: false, theirs: false }, newTime: null });
    expect(await told(ada)).toEqual(["new_time_yes"]);
    expect(said(await bo.post(`${move}/answer`, { answer: "accept" }))).toBe("already_done");
  });
  it("can be half an hour later the same day, and any ask that now clashes ends quietly", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    await free(ada); await free(bo);
    const id = await match(ada, bo), clash = await match(cy, bo, { state: "asked", starts_at: "2026-12-26T18:00:00Z" }), move = `/v1/matches/${id}/reschedule`; // 1 pm
    expect(said(await ada.post(move, { startsAt: "2026-12-26T16:30:00Z" }))).toBe("ok"); // 11:30, ending at 1
    expect(said(await bo.post(`${move}/answer`, { answer: "accept" }))).toBe("ok");
    expect([(await row(id)).starts_at.toISOString(), (await row(clash)).state]).toEqual(["2026-12-26T16:30:00.000Z", "expired"]);
    expect(await told(cy)).toEqual([]);
  });
  it("lapses when nobody answers, and agreeing to one the evening before is confirming it", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await free(ada, [[0, 540, 780], [3, 1080, 1200]]); await free(bo, [[0, 540, 780], [3, 1080, 1200]]);
    const id = await match(ada, bo), move = `/v1/matches/${id}/reschedule`;
    await ada.post(move, { startsAt: SUN_10AM });
    h.setTime("2026-12-23T15:00:00Z"); // a day later
    expect((await bo.get(`/v1/matches/${id}`)).body.newTime).toBeNull();
    expect(await h.runJob("ask_expiry", marketId)).toBe(1);
    expect(said(await ada.post(move, { startsAt: "2026-12-23T23:00:00Z" }))).toBe("ok"); // tonight at 6
    expect((await bo.post(`${move}/answer`, { answer: "accept" })).body).toMatchObject({ status: "confirmed", confirm: { mine: true, theirs: true } });
    expect((await told(ada)).at(-1)).toBe("both_confirmed");
    h.setTime(TUESDAY);
  });
  it("can't be agreed for a court that has closed since", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await free(ada); await free(bo);
    const id = await match(ada, bo), move = `/v1/matches/${id}/reschedule`;
    await ada.post(move, { startsAt: SUN_10AM });
    await h.sql`update facility set active = false where market_id = ${marketId}`;
    expect(said(await bo.post(`${move}/answer`, { answer: "accept" }))).toBe("time_gone");
  });
  it("no keeps it where it was, and another time is an answer too", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await free(ada); await free(bo);
    const id = await match(ada, bo), move = `/v1/matches/${id}/reschedule`;
    await ada.post(move, { startsAt: SUN_10AM });
    expect(said(await ada.post(move, { startsAt: SUN_10AM }))).toBe("not_your_turn");
    expect((await bo.post(move, { startsAt: "2027-01-02T15:00:00Z" })).body.newTime).toMatchObject({ mine: true, words: "Saturday next week, 10 am" });
    expect((await ada.post(`${move}/answer`, { answer: "decline" })).body).toMatchObject({ newTime: null, when: { words: "Saturday, 10 am" } });
    expect((await h.messages(bo.id)).map((m) => [m.template, m.params.when])).toEqual([["new_time", "Sunday, 10 am"], ["new_time_no", "Saturday, 10 am"]]);
    expect((await h.events("reschedule_answered")).filter((e) => e.match_id === id).map((e) => e.props.answer)).toEqual(["counter", "decline"]);
  });
  it("must suit both, and can't be asked in the last twelve hours", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    await free(ada); await free(bo, [[0, 540, 780], [6, 540, 720]]);
    const id = await match(ada, bo), move = `/v1/matches/${id}/reschedule`;
    expect(said(await ada.post(move, { startsAt: "2027-01-02T17:00:00Z" }))).toBe("time_gone");
    expect(said(await ada.post(move, { startsAt: "2026-12-26T15:00:00Z" }))).toBe("time_gone"); // when it already is
    const busy = await match(ada, cy, { starts_at: SUN_10AM });
    expect(said(await ada.post(move, { startsAt: SUN_10AM }))).toBe("busy_then");
    await h.sql`delete from match where id = ${busy}`;
    h.setTime("2026-12-26T03:01:00Z");
    expect(said(await ada.post(move, { startsAt: SUN_10AM }))).toBe("too_late");
    h.setTime(TUESDAY);
  });
  it("someone who asked to move and got no answer wasn't silent", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await free(ada); await free(bo);
    const id = await match(ada, bo);
    h.setTime("2026-12-25T20:00:00Z");
    await ada.post(`/v1/matches/${id}/reschedule`, { startsAt: SUN_10AM });
    h.setTime("2026-12-26T01:00:00Z");
    await h.runJob("confirm_release", marketId);
    expect([(await outcome(id, ada))!.outcome, (await outcome(id, bo))!.outcome]).toEqual(["not_their_doing", "went_silent"]);
    expect([(await ada.get(`/v1/matches/${id}`)).body.note, (await bo.get(`/v1/matches/${id}`)).body.note]).toEqual(["Bo didn't confirm. Nothing you did.", "You didn't confirm in time. Cancelling is always better than silence."]);
    h.setTime(TUESDAY);
  });
  it("saying yes while booked elsewhere at that moment gives one match", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    await free(ada); await free(bo);
    const id = await match(ada, bo), other = await match(bo, cy, { state: "asked", starts_at: SUN_10AM });
    await ada.post(`/v1/matches/${id}/reschedule`, { startsAt: SUN_10AM });
    const answers = await Promise.all([bo.post(`/v1/matches/${id}/reschedule/answer`, { answer: "accept" }), cy.post(`/v1/matches/${other}/accept`)]);
    expect([["ok", "time_gone"], ["busy_then", "ok"]]).toContainEqual(answers.map(said));
    expect(await h.sql`select id from match where ${bo.id} in (a_id, b_id) and state = 'scheduled' and starts_at = ${SUN_10AM}`).toHaveLength(1);
  });
});

it("someone deleting their account calls the match off without saying so", async () => {
  const { people: [ada, bo] } = await town("Ada", "Bo");
  const id = await match(ada, bo);
  expect(said(await ada.post("/v1/me/delete", { sure: true }))).toBe("ok");
  expect((await bo.get(`/v1/matches/${id}`)).body).toMatchObject({ status: "cancelled", headline: "Your match is off", note: "Nothing you did.", phone: null, opponent: { photo: null } });
});

describe("when one blocks the other", () => {
  it("asks end quietly and an agreed match is left for them to decide", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const agreed = await match(ada, bo);
    await free(ada); await free(bo);
    await bo.post(`/v1/matches/${agreed}/reschedule`, { startsAt: SUN_10AM });
    const asked = await match(ada, bo, { state: "asked", starts_at: "2026-12-28T15:00:00Z" });
    expect((await bo.post("/v1/people/block", { matchId: asked })).status).toBe(200);
    expect([(await row(agreed)).state, (await row(asked)).state]).toEqual(["scheduled", "expired"]);
    expect((await ada.get(`/v1/matches/${agreed}`)).body.newTime).toBeNull();
    expect(await told(ada)).toEqual(["new_time"]);
    expect((await ada.get(`/v1/matches/${asked}`)).body.headline).toBe("No answer from Bo");
  });
});
