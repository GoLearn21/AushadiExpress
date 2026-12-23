/** Asking, answering, confirming, calling off (tickets 11, 12, 16). */
import { describe, expect, it } from "vitest";
import { harness, TUESDAY, type Person } from "./harness.js";
import { FRI_10AM, FRI_5PM, FRI_8PM, SAT_10AM, said, scene } from "./matches.setup.js";

const h = await harness();
const { town, match, photo, row, outcome, told, asks } = scene(h);

/** Who the Matcher will look for again. */
const looking = async (...people: Person[]) => (await h.sql`select player_id from search where player_id = any(${people.map((p) => p.id)})`).map((x) => x.player_id);

describe("asking", () => {
  it("reaches the other person, who sees who, when and where, and what each answer costs", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const { body } = await asks(ada, bo);
    expect((await h.messages(bo.id)).map((m) => [m.template, m.params, m.link])).toEqual([["asked_to_play", { name: "Ada", when: "Saturday, 10 am", court: "Riverside Courts" }, `/match/${body.matchId}`]]);
    const t = (await bo.get(`/v1/matches/${body.matchId}`)).body;
    expect(t).toMatchObject({
      status: "waiting_on_me", headline: "Ada wants to play", note: "Answer by tomorrow, 10 am. Saying no is free.", when: { startsAt: "2026-12-26T15:00:00.000Z", words: "Saturday, 10 am" }, minutes: 90, date: { weekday: "Sat", day: "26", month: "Dec", clock: "10 am" },
      opponent: { firstName: "Ada", standing: "New to Rally", reliable: false, level: "Right around your level", photo: null },
      court: { name: "Riverside Courts", meetAt: "the gate by court 1" }, balls: "Ada brings the balls.", phone: null, confirm: null,
      cancelling: { now: "Saying no is free.", ladder: [{ notice: "12 hours or more before", counts: "Free", now: true }, { notice: "1 to 12 hours before", counts: "Half a miss", now: false }, { notice: "In the last hour", counts: "Three quarters of a miss", now: false }] },
      actions: ["accept", "decline", "report_player"],
    });
    expect((await ada.get("/v1/matches")).body.waitingOnThem.map((m: any) => m.headline)).toEqual(["Waiting for Bo"]);
    expect((await bo.get("/v1/matches")).body.waitingOnMe).toHaveLength(1);
    expect((await h.events("asked")).at(-1)!.props).toMatchObject({ source: "rematch", level_gap: 0, travel_minutes: 5 });
  });
  it.each([
    ["in 59 minutes", "2026-12-22T15:30:00Z", {}, "time_gone"],
    ["in the past", "2026-12-21T15:00:00Z", {}, "time_gone"],
    ["in an hour", "2026-12-22T16:00:00Z", {}, "ok"],
    ["22 days out", "2027-01-13T15:00:00Z", {}, "time_gone"],
    ["off the half hour", "2026-12-26T15:10:00Z", {}, "time_gone"],
    ["at a court that isn't there", SAT_10AM, { facilityId: "nowhere" }, "time_gone"],
    // Northside has no lights. The sun sets at 4:32 pm: 3 to 4:30 fits, 3:30 to 5 doesn't.
    ["in daylight without lights", "2026-12-26T20:00:00Z", { facilityId: "north" }, "ok"],
    ["into the dark without lights", "2026-12-26T20:30:00Z", { facilityId: "north" }, "time_gone"],
    ["in the evening with lights", "2026-12-27T00:00:00Z", {}, "ok"],
  ])("for a time %s", async (_, startsAt, over: { facilityId?: string }, expected) => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    expect(said(await asks(ada, bo, startsAt, over.facilityId === "north" ? { facilityId: `${marketId}-north` } : over))).toBe(expected);
  });
  it("won't use a closed court or one in another Market", async () => {
    const there = await town("Zoe"), { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await h.sql`update facility set active = false where id = ${`${marketId}-oak`}`;
    expect(said(await asks(ada, bo, SAT_10AM, { facilityId: `${marketId}-oak` }))).toBe("time_gone");
    expect(said(await asks(ada, bo, SAT_10AM, { facilityId: `${there.marketId}-river` }))).toBe("time_gone");
  });
  it("tells me when I'm busy, an hour either side included", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    await match(ada, cy); // 10 to 11:30
    expect(said(await asks(ada, bo, "2026-12-26T17:00:00Z"))).toBe("busy_then"); // noon
    expect(said(await asks(ada, bo, "2026-12-26T17:30:00Z"))).toBe("ok"); // 12:30
  });
  it("gives one and the same answer whatever the reason is on their side", async () => {
    const answers = [];
    for (const why of ["busy", "paused", "gone", "moved", "blocked me", "I blocked"]) {
      const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy"), other = (await town()).marketId;
      if (why === "busy") await match(cy, bo);
      if (why === "paused") await h.sql`update player set paused_at = now() where id = ${bo.id}`;
      if (why === "gone") await h.sql`update player set deleted_at = now() where id = ${bo.id}`;
      if (why === "moved") await h.sql`update player set market_id = ${other} where id = ${bo.id}`;
      if (why === "blocked me") await h.sql`insert into block values (${bo.id}, ${ada.id}, now())`;
      if (why === "I blocked") await h.sql`insert into block values (${ada.id}, ${bo.id}, now())`;
      const { status, body } = await asks(ada, bo);
      answers.push([status, body.error]);
    }
    expect(new Set(answers.map((x) => JSON.stringify(x)))).toEqual(new Set([JSON.stringify([409, { code: "time_gone", say: "That time has just gone." }])]));
  });
  it("isn't open to someone paused, nor twice between the same two, whoever asks", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    const both = await Promise.all([asks(ada, bo), asks(bo, ada, "2026-12-27T15:00:00Z")]);
    expect(both.map(said).sort()).toEqual(["already_done", "ok"]);
    await h.sql`update player set paused_at = now() where id = ${cy.id}`;
    expect(said(await asks(cy, ada))).toBe("paused");
  });
  it("from someone leaving at that very moment leaves nobody waiting on them", async () => {
    for (let round = 0; round < 5; round++) {
      const { people: [ada, bo] } = await town("Ada", "Bo");
      const before = await match(ada, bo, { state: "confirmed", starts_at: "2026-12-12T15:00:00Z" });
      await Promise.all([ada.post("/v1/me/delete", { sure: true }), ada.post(`/v1/matches/${before}/again`, { startsAt: SAT_10AM })]);
      const [gone] = await h.sql`select deleted_at from player where id = ${ada.id}`;
      expect((await h.sql`select id from match where a_id = ${ada.id} and state = 'asked'`).length).toBe(gone!.deleted_at ? 0 : 1);
    }
  });
  it("is limited to twelve a week, and a refusal costs nothing", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await h.sql`insert into rate_bucket values (${ada.id}, 'asks', 1, ${h.now})`;
    expect(said(await asks(ada, bo, "2026-12-26T15:10:00Z"))).toBe("time_gone");
    const first = await asks(ada, bo);
    expect(said(first)).toBe("ok");
    await bo.post(`/v1/matches/${first.body.matchId}/decline`);
    expect(said(await asks(ada, bo))).toBe("too_often");
  });
  it.each([
    ["a day", SAT_10AM, "2026-12-23T15:00:00.000Z"],
    ["until three hours before", "2026-12-23T00:00:00Z", "2026-12-22T21:00:00.000Z"],
    ["half an hour at least", "2026-12-22T17:00:00Z", "2026-12-22T15:30:00.000Z"],
  ])("waits %s for an answer", async (_, startsAt, answerBy) => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const { body } = await asks(ada, bo, startsAt);
    expect((await row(body.matchId)).answer_by.toISOString()).toBe(answerBy);
  });
  it("only goes to someone I've had a match with", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    const theirs = await match(bo, cy, { state: "confirmed" }), refused = await match(ada, bo, { state: "declined" });
    expect(said(await ada.post(`/v1/matches/${theirs}/again`, { startsAt: SAT_10AM }))).toBe("not_found");
    expect(said(await ada.post(`/v1/matches/${refused}/again`, { startsAt: SAT_10AM }))).toBe("not_yet");
  });
});

describe("answering", () => {
  it("yes puts the match on for both", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { state: "asked" });
    expect(said(await ada.post(`/v1/matches/${id}/accept`))).toBe("not_your_turn");
    const r = await bo.post(`/v1/matches/${id}/accept`);
    expect(r.body).toMatchObject({ status: "on", headline: "You're on with Ada", note: "Confirm by Friday, 8 pm, or the match is released.", confirm: { mine: false, theirs: false, by: { words: "Friday, 8 pm" } } });
    expect(await told(ada)).toEqual(["ask_accepted"]);
    expect((await ada.get("/v1/matches")).body.upcoming.map((m: any) => m.id)).toEqual([id]);
    expect(said(await bo.post(`/v1/matches/${id}/accept`))).toBe("already_done");
  });
  it("no is free and gentle", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { state: "asked" });
    expect((await bo.post(`/v1/matches/${id}/decline`)).body).toMatchObject({ status: "declined", note: "That's fine. It doesn't count against you." });
    expect(await told(ada)).toEqual(["ask_declined"]);
    expect(await outcome(id, bo)).toBeUndefined();
  });
  it("is too late after the deadline, before and after the clock has noticed", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { state: "asked" });
    h.setTime("2026-12-23T15:00:00Z");
    expect(said(await bo.post(`/v1/matches/${id}/accept`))).toBe("too_late");
    expect(await h.runJob("ask_expiry", marketId)).toBe(1);
    expect(await h.runJob("ask_expiry", marketId)).toBe(0);
    expect(said(await bo.post(`/v1/matches/${id}/accept`))).toBe("too_late");
    expect([await told(ada), await told(bo)]).toEqual([["ask_expired"], []]);
    h.setTime(TUESDAY);
  });
  it("yes isn't open to someone paused, or for a court that has closed since", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { state: "asked", facility_id: `${marketId}-oak` });
    await h.sql`update facility set active = false where id = ${`${marketId}-oak`}`;
    expect(said(await bo.post(`/v1/matches/${id}/accept`))).toBe("time_gone");
    await h.sql`update player set paused_at = ${h.now} where id = ${bo.id}`;
    expect(said(await bo.post(`/v1/matches/${id}/accept`))).toBe("paused");
  });
  it("someone else's match doesn't exist", async () => {
    const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    const id = await match(ada, bo, { state: "asked" });
    for (const what of ["accept", "decline", "confirm", "cancel", "late", "here", "move-court", "no-show", "contest"]) expect(said(await cy.post(`/v1/matches/${id}/${what}`, { from: "anywhere" })), what).toBe("not_found");
    expect(said(await cy.get(`/v1/matches/${id}`))).toBe("not_found");
    expect(said(await cy.get(`/v1/matches/${id}/times`))).toBe("not_found");
  });
  it("two people saying yes for the same hour gives one match", async () => {
    for (let round = 0; round < 5; round++) {
      const { people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
      const one = await match(ada, bo, { state: "asked" }), two = await match(bo, cy, { state: "asked", starts_at: "2026-12-26T16:00:00Z" });
      const answers = await Promise.all([bo.post(`/v1/matches/${one}/accept`), cy.post(`/v1/matches/${two}/accept`)]);
      expect(answers.map(said).sort()).toEqual(["ok", "time_gone"]);
      expect([(await row(one)).state, (await row(two)).state].sort()).toEqual(["expired", "scheduled"]);
    }
  });
  it("two people answering each other out loud at once both get through", async () => {
    for (let round = 0; round < 4; round++) {
      const { people } = await town("Ada", "Bo"), [ada, bo] = people;
      const ids = [await match(ada, bo, { state: "asked" }), await match(bo, ada, { state: "asked", starts_at: "2026-12-27T15:00:00Z" })];
      const turns = await Promise.all([ada, bo].map(async (p) => (await p.post("/v1/talk/turn", { turn: (await p.post("/v1/talk/open")).body.turn, heard: "start over", typed: true })).body.turn));
      const answers = await Promise.all([ada, bo].map((p, i) => p.post("/v1/talk/turn", { turn: turns[i], heard: "yes", typed: true })));
      expect(answers.map(said)).toEqual(["ok", "ok"]);
      expect(await Promise.all(ids.map(async (id) => (await row(id)).state))).toEqual(["scheduled", "scheduled"]);
    }
  });
  it("yes meeting 'never mind' ends one way, never both", async () => {
    for (let round = 0; round < 5; round++) {
      const { people: [ada, bo] } = await town("Ada", "Bo");
      const id = await match(ada, bo, { state: "asked" });
      const [yes, back] = await Promise.all([bo.post(`/v1/matches/${id}/accept`), ada.post(`/v1/matches/${id}/cancel`)]);
      const m = await row(id);
      // If the yes came first, taking it back is an ordinary cancellation, days ahead and free.
      expect([said(yes), said(back), m.state, m.cancel_reason]).toEqual(said(yes) === "ok" ? ["ok", "ok", "cancelled", "cant_make_it"] : ["time_gone", "ok", "cancelled", "withdrawn"]);
    }
  });
  it("taking an ask back leaves no mark, and tells the other it was nothing they did", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { state: "asked" });
    expect((await ada.get(`/v1/matches/${id}`)).body.cancelling.now).toBe("Taking this back is free.");
    expect((await ada.post(`/v1/matches/${id}/cancel`)).body.status).toBe("withdrawn");
    expect(await outcome(id, ada)).toBeUndefined();
    expect((await bo.get(`/v1/matches/${id}`)).body).toMatchObject({ status: "withdrawn", note: "Ada had to take it back. Nothing you did.", actions: ["find_another", "report_player"] });
  });
});

describe("confirming", () => {
  it("opens a day before, needs a photo, and swaps phone numbers only when both have", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await h.sql`update player set phone = case when id = ${ada.id} then '+12125550101' else '+12125550102' end where id in (${ada.id}, ${bo.id})`;
    const id = await match(ada, bo), confirm = `/v1/matches/${id}/confirm`;
    h.setTime("2026-12-25T14:59:00Z");
    expect(said(await ada.post(confirm))).toBe("not_yet");
    h.setTime(FRI_10AM);
    expect(said(await ada.post(confirm))).toBe("photo_first");
    expect((await ada.get(`/v1/matches/${id}`)).body.actions).toEqual(["add_photo", "propose_time", "cancel", "report_player"]);
    await photo(ada, bo);
    expect((await ada.post(confirm)).body).toMatchObject({ status: "on", phone: null, note: "You've confirmed. Waiting for Bo.", confirm: { mine: true, theirs: false } });
    expect((await bo.get(`/v1/matches/${id}`)).body.phone).toBeNull();
    expect(said(await ada.post(confirm))).toBe("already_done");
    expect((await bo.post(confirm)).body).toMatchObject({ status: "confirmed", phone: "+12125550101" });
    expect((await ada.get(`/v1/matches/${id}`)).body).toMatchObject({ status: "confirmed", phone: "+12125550102", opponent: { photo: `/v1/photos/${bo.id}` } });
    h.setTime("2026-12-26T16:30:00Z");
    expect((await ada.get(`/v1/matches/${id}`)).body.phone).toBeNull();
    expect([await told(ada), await told(bo)]).toEqual([["both_confirmed"], ["both_confirmed"]]);
    h.setTime(TUESDAY);
  });
  it("both at once still tells each once", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await photo(ada, bo);
    const id = await match(ada, bo);
    h.setTime(FRI_10AM);
    expect((await Promise.all([ada, bo].map((p) => p.post(`/v1/matches/${id}/confirm`)))).map(said)).toEqual(["ok", "ok"]);
    expect([await told(ada), await told(bo)]).toEqual([["both_confirmed"], ["both_confirmed"]]);
    h.setTime(TUESDAY);
  });
  it("can be done from the reminder on, even for a late match", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await photo(ada, bo);
    const id = await match(ada, bo, { starts_at: "2026-12-27T02:00:00Z" }); // Saturday 9 pm: a day before is past the deadline
    h.setTime(FRI_5PM);
    expect(said(await ada.post(`/v1/matches/${id}/confirm`))).toBe("ok");
    h.setTime(TUESDAY);
  });
  it("is done by saying yes, once the evening before has come", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { state: "asked", answer_by: "2026-12-26T12:00:00Z" });
    h.setTime(FRI_5PM);
    expect((await bo.post(`/v1/matches/${id}/accept`)).body).toMatchObject({ status: "confirmed", confirm: { mine: true, theirs: true } });
    expect([await told(ada), await told(bo)]).toEqual([["both_confirmed"], ["both_confirmed"]]);
    h.setTime(TUESDAY);
  });
  it("reminds each silent person once, at 5 pm the evening before", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await match(ada, bo, { a_confirmed_at: FRI_10AM });
    h.setTime("2026-12-25T21:59:00Z");
    expect(await h.runJob("confirm_reminder", marketId)).toBe(0);
    h.setTime(FRI_5PM);
    expect(await h.runJob("confirm_reminder", marketId)).toBe(1);
    h.setTime("2026-12-25T22:01:00Z");
    expect(await h.runJob("confirm_reminder", marketId)).toBe(0);
    expect((await h.messages(bo.id)).map((m) => m.params)).toEqual([{ name: "Ada", when: "tomorrow, 10 am", by: "8 pm" }]);
    expect(await told(ada)).toEqual([]);
    h.setTime(TUESDAY);
  });
  it("releases the match at 8 pm: silence counts, and whoever confirmed is told it was nothing they did", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    await photo(ada, bo);
    const id = await match(ada, bo, { a_confirmed_at: FRI_10AM }), sunday = await match(ada, bo, { starts_at: "2026-12-27T15:00:00Z" });
    h.setTime("2026-12-26T00:59:00Z");
    expect(await h.runJob("confirm_release", marketId)).toBe(0);
    h.setTime(FRI_8PM);
    expect(said(await bo.post(`/v1/matches/${id}/confirm`))).toBe("too_late");
    expect(await h.runJob("confirm_release", marketId)).toBe(1);
    expect(await h.runJob("confirm_release", marketId)).toBe(0);
    expect(await row(id)).toMatchObject({ state: "cancelled", cancel_reason: "unconfirmed" });
    expect((await row(sunday)).state).toBe("scheduled");
    expect(await outcome(id, bo)).toMatchObject({ outcome: "went_silent", said_by: "clock" });
    expect(await outcome(id, ada)).toMatchObject({ outcome: "not_their_doing" });
    expect([await told(ada), await told(bo)]).toEqual([["match_released"], ["you_went_silent"]]);
    expect(await looking(ada, bo)).toEqual([ada.id]);
    expect((await ada.get(`/v1/matches/${id}`)).body).toMatchObject({ status: "released", note: "Bo didn't confirm. Nothing you did." });
    expect((await h.events("match_released")).at(-1)).toMatchObject({ match_id: id, props: { silent_sides: 1 } });
    h.setTime(TUESDAY);
  });
  it("keeps to 8 pm on the wall when the clocks change overnight", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo, { starts_at: "2027-03-14T14:00:00Z" }); // Sunday 10 am, an hour after spring forward took one away
    h.setTime("2027-03-14T00:59:00Z"); // Saturday 7:59 pm
    expect((await ada.get(`/v1/matches/${id}`)).body.confirm.by).toEqual({ startsAt: "2027-03-14T01:00:00.000Z", words: "today, 8 pm" });
    expect(await h.runJob("confirm_release", marketId)).toBe(0);
    h.setTime("2027-03-14T01:00:00Z");
    expect(await h.runJob("confirm_release", marketId)).toBe(1);
    h.setTime(TUESDAY);
  });
  it("leaves a match alone once it has started, however late the clock is", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:05:00Z");
    expect(await h.runJob("confirm_release", marketId)).toBe(0);
    expect((await row(id)).state).toBe("scheduled");
    h.setTime(TUESDAY);
  });
});

describe("calling it off", () => {
  it.each([
    ["a day ahead", "2026-12-25T14:00:00Z", "Calling it off now is free.", 25],
    ["twelve hours ahead", "2026-12-26T03:00:00Z", "Calling it off now is free.", 12],
    ["six hours ahead", "2026-12-26T09:00:00Z", "Calling it off now counts as half a miss.", 6],
    ["an hour ahead", "2026-12-26T14:00:00Z", "Calling it off now counts as half a miss.", 1],
    ["half an hour ahead", "2026-12-26T14:30:00Z", "Calling it off now counts as three quarters of a miss.", 0.5],
  ])("%s shows its cost first, then records the notice given", async (_, at, words, hours) => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime(at);
    expect((await ada.get(`/v1/matches/${id}`)).body.cancelling.now).toBe(words);
    expect((await ada.post(`/v1/matches/${id}/cancel`, { reason: "cant_make_it" })).body.status).toBe("cancelled");
    expect(await outcome(id, ada)).toEqual({ outcome: "cancelled", notice_hours: hours, said_by: ada.id });
    expect(await outcome(id, bo)).toMatchObject({ outcome: "not_their_doing" });
    expect(await told(bo)).toEqual(["match_cancelled"]);
    expect(await looking(ada, bo)).toEqual([bo.id]);
    h.setTime(TUESDAY);
  });
  it.each(["rain", "court_closed", "injury", "felt_unsafe"])("for %s counts against nobody", async (reason) => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T14:30:00Z");
    await ada.post(`/v1/matches/${id}/cancel`, { reason });
    expect([(await outcome(id, ada))!.outcome, (await outcome(id, bo))!.outcome]).toEqual(["not_their_doing", "not_their_doing"]);
    h.setTime(TUESDAY);
  });
  it("because it felt unsafe offers a report, and never tells the other person why", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    const { body } = await ada.post(`/v1/matches/${id}/cancel`, { reason: "felt_unsafe" });
    expect(body).toMatchObject({ note: "You can report what happened. Bo won't be told." });
    expect(body.actions).toContain("report_player");
    expect(body.actions).not.toContain("play_again");
    expect(JSON.stringify([(await bo.get("/v1/matches")).body, await h.messages(bo.id)])).not.toMatch(/unsafe|felt/i);
  });
  it("puts the photo away too, and so does a block, so no picture is ever promised that won't load", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    await photo(bo);
    const off = await match(ada, bo), on = await match(ada, bo, { starts_at: "2026-12-27T15:00:00Z" }), shown = async (id: string) => (await ada.get(`/v1/matches/${id}`)).body.opponent.photo;
    expect(await shown(off)).toBe(`/v1/photos/${bo.id}`);
    await ada.post(`/v1/matches/${off}/cancel`);
    expect([await shown(off), await shown(on)]).toEqual([null, `/v1/photos/${bo.id}`]);
    await ada.post("/v1/people/block", { matchId: on });
    expect(await shown(on)).toBeNull();
  });
  it("isn't possible once it has started, and only happens once", async () => {
    const { people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo), later = await match(ada, bo, { starts_at: "2026-12-27T15:00:00Z" });
    const twice = await Promise.all([ada.post(`/v1/matches/${later}/cancel`), bo.post(`/v1/matches/${later}/cancel`)]);
    expect(twice.map(said).sort()).toEqual(["already_done", "ok"]);
    h.setTime(SAT_10AM);
    expect(said(await ada.post(`/v1/matches/${id}/cancel`))).toBe("too_late");
    h.setTime(TUESDAY);
  });
});
