/** The Operator's day (ticket 19): what is waiting, and doing something about it. */
import { describe, expect, it } from "vitest";
import { harness } from "./harness.js";
import { OPENED, desk, said } from "./ops.setup.js";

const h = await harness(), d = desk(h);
const who = (p: { id: string; name: string }) => ({ id: p.id, firstName: p.name });

describe("today", () => {
  it("is for whoever runs that Market, and shows them no other", async () => {
    const t = await d.town("Ana", "Ben"), u = await d.town("Cam", "Dee");
    await d.dispute(t, t.people[0], t.people[1]);
    expect(said(await t.people[0].get("/v1/operator/today"))).toBe("not_operator");
    expect(said(await u.op.get(`/v1/operator/today?marketId=${t.marketId}`))).toBe("not_operator");
    expect(JSON.stringify((await u.op.get("/v1/operator/today")).body)).not.toMatch(/Ana|Ben/);
  });
  it("is empty when nothing is waiting", async () => {
    const t = await d.town("Ana");
    const { body } = await t.op.get("/v1/operator/today");
    expect(body.queues.map((q: any) => [q.id, q.count, q.items.length])).toEqual(["reports", "disputes", "no_shows", "paused", "offers", "first_offers", "no_offer", "courts", "feedback", "jobs", "messages"].map((x) => [x, 0, 0]));
  });
  it("puts someone in danger first, and says when each report is due", async () => {
    const t = await d.town("Ana", "Ben", "Cam"), [ana, ben, cam] = t.people, one = await d.match(t, ana, ben), two = await d.match(t, cam, ben);
    await ana.post("/v1/people/report", { matchId: one, category: "harassed" });
    await cam.post("/v1/people/report", { matchId: two, category: "in_danger" });
    const q = await d.queue(t, "reports");
    expect(q.count).toBe(2);
    expect(q.items).toEqual([
      { id: expect.any(String), title: "Cam reported Ben", note: "In danger. Sent today, 10 am.", due: "Due in 1 hour", urgent: true, people: [who(cam), who(ben)], matchId: two },
      { id: expect.any(String), title: "Ana reported Ben", note: "Harassed. Sent today, 10 am.", due: "Due in 24 hours", urgent: false, people: [who(ana), who(ben)], matchId: one }]);
  });
  it("shows a dispute as what each of them said, without having to work out whose games are whose", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.dispute(t, ana, ben);
    expect((await d.queue(t, "disputes")).items).toEqual([{ id, title: "Ana and Ben", note: "Today, 8 am, Riverside Courts", due: "Due in 14 days", urgent: false, people: [who(ana), who(ben)], matchId: id, versions: [
      { by: who(ana), words: "Ana won 6–4, 6–3", score: { outcome: "completed", sets: [[6, 4], [6, 3]] } },
      { by: who(ben), words: "Ben won 6–4, 3–6, 10–7", score: { outcome: "completed", sets: [[4, 6], [6, 3], [7, 10]] } }] }]);
  });
  it("shows a no-show they disagree on, with who tapped that they were there, until a score settles it", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.match(t, ana, ben, { b_here_at: "2026-12-22T12:55:00Z" });
    await ana.post(`/v1/matches/${id}/no-show`);
    expect((await d.queue(t, "no_shows")).items).toEqual([{ id: `${id}:${ben.id}`, title: "Ana says Ben didn't come", note: `Ben disagrees. Today, 8 am, Riverside Courts. Ben tapped "I'm here".`, due: null, urgent: false, people: [who(ben), who(ana)], matchId: id }]);
    await ben.post(`/v1/matches/${id}/score`, { score: { outcome: "completed", sets: [[6, 4], [6, 3]] } });
    expect((await d.queue(t, "no_shows")).count).toBe(0);
    expect(said(await t.op.does(`no-shows/${id}/rule`, { playerId: ben.id, counts: true }))).toBe("already_done");
  });
  it("keeps the second no-show when each says the other didn't come, after the first is ruled on", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.match(t, ana, ben), rule = (p: typeof ana, counts: boolean) => t.op.does(`no-shows/${id}/rule`, { playerId: p.id, counts });
    await ana.post(`/v1/matches/${id}/no-show`); await ben.post(`/v1/matches/${id}/no-show`);
    expect((await d.queue(t, "no_shows")).count).toBe(2);
    expect(said(await rule(ben, false))).toBe("ok");
    expect((await d.queue(t, "no_shows")).items.map((x: any) => x.title)).toEqual(["Ben says Ana didn't come"]);
    expect(said(await rule(ana, true))).toBe("ok");
    expect((await d.queue(t, "no_shows")).count).toBe(0);
    expect(await d.row("match", id)).toMatchObject({ state: "cancelled", resolution: "no_show" });
  });
  it("lists people nobody has been found for, each in one place only", async () => {
    const t = await d.town("Ana", "Ben", "Cam", "Dee"), [ana, ben, cam, dee] = t.people;
    await d.settled(ana, ben, cam, dee);
    for (const p of [ana, ben, cam]) await d.free(p);
    await h.runJob("first_offer_sla", t.marketId); // all three have waited twelve days
    await d.offer(t, ben, cam, { state: "lapsed", created_at: "2026-12-11T15:00:00Z" });
    await d.offer(t, cam, ben, { state: "declined", created_at: "2026-12-20T15:00:00Z" });
    // Dee never said when she's free, so nobody is looking for her.
    expect((await d.queue(t, "first_offers")).items).toMatchObject([{ id: ana.id, title: "Ana", note: "Told us their times Dec 10, 10 am.", due: "11 days late" }]);
    expect((await d.queue(t, "no_offer")).items).toMatchObject([{ id: ben.id, title: "Ben", note: "Last Offer Dec 11, 10 am." }]);
  });
  it("shows Offers waiting to go out while there is still time to send them", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.offer(t, ana, ben);
    await d.offer(t, ben, ana, { answer_by: "2026-12-22T15:30:00Z" });
    const { items } = await d.queue(t, "offers");
    expect(items).toEqual([{ id, title: "Ana and Ben", note: "Saturday, 10 am, Oak Hill Park. Levels 3.4 and 3.4.", due: "Due in 47 hours", urgent: false, people: [who(ana), who(ben)], matchId: null }]);
    expect((await t.op.post("/v1/operator/offers/release", { ids: [items[0].id] })).body).toEqual({ released: [id] });
    expect((await d.queue(t, "offers")).count).toBe(0);
  });
  it("shows a job only while it is failing, and says so when the clock has stopped", async () => {
    const t = await d.town("Ana"), run = (job: string, as_of: string, over: object) => d.put("job_run", { job, market_id: t.marketId, as_of, finished_at: as_of, ...over });
    await run("rating_period", "2026-12-22T08:00:00Z", { error: "out of memory" });
    await run("matcher_pass", "2026-12-22T12:30:00Z", { error: "timeout" }); await run("matcher_pass", "2026-12-22T12:31:00Z", { changed: 3 });
    await run("housekeeping", "2026-12-22T09:30:00Z", { finished_at: null });
    expect((await d.queue(t, "jobs")).items.map((x: any) => [x.title, x.note])).toEqual([["housekeeping", "Never finished. Today, 4:30 am."], ["rating_period", "Out of memory. Today, 3 am."]]);
    const u = await d.town("Ben");
    await h.sql`update job_run set as_of = '2026-12-22T14:40:00Z' where market_id = ${u.marketId}`;
    expect(await d.queue(u, "jobs")).toMatchObject({ count: 1, items: [{ title: "The clock has stopped", note: "Nothing timed has run since today, 9:40 am.", urgent: true }] });
  });
  it("shows messages that never arrived, by what they said", async () => {
    const t = await d.town("Ana"), [ana] = t.people;
    const lost = (over: object) => d.put("notification_delivery", { market_id: t.marketId, player_id: ana.id, channel: "sms", template: "ask_accepted", params: h.sql.json({ name: "Ben", when: "Saturday, 10 am", court: "Oak Hill Park" }) as never,
      link: "/match/abc", state: "failed", error: "unreachable", next_try_at: h.now, origin_req_id: "r", created_at: "2026-12-22T13:00:00Z", ...over });
    await lost({}); await lost({ state: "sent" }); await lost({ created_at: "2026-12-15T13:00:00Z" });
    expect((await d.queue(t, "messages")).items).toMatchObject([{ title: "Ana", note: `"Ben said yes" didn't go, by text, today, 8 am. Unreachable.`, matchId: "abc" }]);
  });
  it("counts the whole queue even when it only draws the start of it", async () => {
    const t = await d.town("Ana"), [ana] = t.people;
    await h.sql`insert into feedback ${h.sql(Array.from({ length: 60 }, (_, i) => ({ id: `f${i}-${t.marketId}`, market_id: t.marketId, player_id: ana.id, category: "other", screen: "/", created_at: h.now })))}`;
    const q = await d.queue(t, "feedback");
    expect([q.count, q.items.length]).toEqual([60, 50]);
  });
  it("never carries anyone's email or phone", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people;
    await h.sql`update player set phone = '+12125550123', paused_at = '2026-12-21T15:00:00Z' where id = ${ana.id}`;
    await d.dispute(t, ana, ben);
    const all = JSON.stringify([(await t.op.get("/v1/operator/today")).body, (await t.op.get(`/v1/operator/player/${ana.id}`)).body, (await t.op.get("/v1/operator/players?name=an")).body]);
    expect(all).toContain("Paused yesterday, 10 am"); expect(all).not.toMatch(/2125550123|example\.test/);
  });
});

describe("the time it takes (story 128)", () => {
  it("runs from opening to finishing, shared between the people it was about", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.dispute(t, ana, ben);
    await t.op.does(`disputes/${id}/rule`, { score: null, openedAt: "2026-12-22T14:58:01Z" });
    expect(await d.minutes(t)).toEqual([{ capability: "rule_dispute", cause: "score_dispute", seconds: 59, player_id: ana.id }, { capability: "rule_dispute", cause: "score_dispute", seconds: 60, player_id: ben.id }]);
    const [audit] = await h.sql`select source, actor, subject from audit_event where capability = 'rule_dispute' and subject = ${id}`;
    expect(audit).toEqual({ source: "operator", actor: t.op.subject, subject: id });
  });
  it("is never less than nothing or more than half an hour", async () => {
    const t = await d.town("Ana"), settings = { autoOffers: true, reviewOneIn: 5 };
    await t.op.does("market", { ...settings, openedAt: "2026-12-21T09:00:00Z" });
    await t.op.does("market", { ...settings, openedAt: "2026-12-22T15:05:00Z" });
    expect((await d.minutes(t)).map((m) => m.seconds)).toEqual([0, 1800]);
  });
  it("isn't written when nothing was done, or twice when the phone sends it twice", async () => {
    const t = await d.town("Ana"), [ana] = t.people, body = { openedAt: OPENED, paused: true };
    expect(said(await t.op.does(`player/${ana.id}/pause`, { paused: false }))).toBe("already_done");
    await t.op.post(`/v1/operator/player/${ana.id}/pause`, body, "pause-ana-1"); await t.op.post(`/v1/operator/player/${ana.id}/pause`, body, "pause-ana-1");
    expect(await d.minutes(t)).toHaveLength(1);
  });
});

describe("deciding about a match", () => {
  it("settles a dispute with a score, keeping what each of them sent", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.dispute(t, ana, ben), { versions } = (await d.queue(t, "disputes")).items[0];
    expect(said(await t.op.does(`disputes/${id}/rule`, { score: { outcome: "completed", sets: [[6, 6]] } }))).toBe("impossible_score");
    expect(said(await t.op.does(`disputes/${id}/rule`, { score: versions[1].score }))).toBe("ok");
    expect(await d.row("match", id)).toMatchObject({ state: "confirmed", resolution: "ruled", rating_weight: 1, result: { winner: 1 } });
    expect(await h.sql`select 1 from attestation where match_id = ${id}`).toHaveLength(2);
    expect((await d.queue(t, "disputes")).count).toBe(0);
    expect(said(await t.op.does(`disputes/${id}/rule`, { score: null }))).toBe("already_done");
  });
  it("can only be done by the Operator of that Market", async () => {
    const t = await d.town("Ana", "Ben"), u = await d.town("Cam"), id = await d.dispute(t, t.people[0], t.people[1]);
    expect(said(await u.op.does(`disputes/${id}/rule`, { score: null }))).toBe("not_found");
    expect(said(await u.op.does(`player/${t.people[0].id}/pause`, { paused: true }))).toBe("not_found");
    expect(said(await u.op.does(`courts/${t.marketId}-river`, { change: { active: false } }))).toBe("not_found");
    expect(said(await u.op.get(`/v1/operator/player/${t.people[0].id}`))).toBe("not_found");
    expect(said(await u.op.post(`/v1/operator/player/${t.people[0].id}/contact`))).toBe("not_found");
    const [ana, ben] = t.people, [cam] = u.people, court = `${t.marketId}-river`, missed = await d.match(t, ana, ben);
    await ana.post(`/v1/matches/${missed}/no-show`); await ben.post(`/v1/matches/${missed}/contest`);
    await ana.post(`/v1/courts/${court}/correction`, { field: "closed", value: "yes" }); await ana.post("/v1/feedback", { category: "other", screen: "/" });
    await ana.post("/v1/people/report", { matchId: missed, category: "harassed" });
    const [report, correction, note] = await Promise.all(["reports", "courts", "feedback"].map(async (q) => (await d.queue(t, q)).items[0].id)), saturday = { startsAt: "2026-12-26T15:00:00Z", bothAgreed: true };
    expect(said(await u.op.does(`no-shows/${missed}/rule`, { playerId: ben.id, counts: true }))).toBe("not_found");
    expect(said(await u.op.does(`reports/${report}/close`, { outcome: "removed" }))).toBe("not_found");
    expect(said(await u.op.does(`corrections/${correction}`, { use: true }))).toBe("already_done");
    expect(said(await u.op.does(`feedback/${note}/handled`))).toBe("already_done");
    expect(said(await u.op.does("matches", { ...saturday, askerId: cam.id, otherId: ana.id, facilityId: `${u.marketId}-river` }))).toBe("not_found");
    expect(said(await t.op.does("matches", { ...saturday, askerId: ana.id, otherId: ben.id, facilityId: `${u.marketId}-river` }))).toBe("cant_pair");
    expect(said(await u.op.does("market", { marketId: t.marketId, autoOffers: true, reviewOneIn: 1 }))).toBe("not_operator");
    for (const q of ["no_shows", "reports", "courts", "feedback"]) expect((await d.queue(t, q)).count, q).toBe(1);
    expect(await d.minutes(u)).toEqual([]);
    expect((await d.row("match", id)).state).toBe("disputed");
  });
  it.each([[true, "no_show", "counted"], [false, "unresolved", "dropped"]])("rules on a no-show: counts %s", async (counts, outcome, state) => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, id = await d.match(t, ana, ben);
    await ana.post(`/v1/matches/${id}/no-show`); await ben.post(`/v1/matches/${id}/contest`);
    expect(said(await t.op.does(`no-shows/${id}/rule`, { playerId: ben.id, counts }))).toBe("ok");
    expect(await h.sql`select outcome from commitment_event where match_id = ${id} and player_id = ${ben.id} and superseded_at is null`).toEqual([{ outcome }]);
    expect(await h.sql`select state from no_show where match_id = ${id}`).toEqual([{ state }]);
    expect((await d.queue(t, "no_shows")).count).toBe(0);
  });
});

describe("closing a report", () => {
  async function reported() {
    const t = await d.town("Ana", "Ben", "Cam"), [ana, ben, cam] = t.people, matchId = await d.match(t, ana, ben);
    await ana.post("/v1/people/report", { matchId, category: "harassed" });
    return { t, ana, ben, cam, id: (await d.queue(t, "reports")).items[0].id as string };
  }
  it("records what was done, once, and counts the time against nobody who could read it", async () => {
    const { t, ana, ben, id } = await reported();
    expect(said(await t.op.does(`reports/${id}/close`, { outcome: "told them off" }))).toBe("bad_input");
    expect(said(await t.op.does(`reports/${id}/close`, { outcome: "warned" }))).toBe("ok");
    expect(await d.row("report", id)).toMatchObject({ state: "closed", outcome: "warned", closed_at: h.now });
    expect(said(await t.op.does(`reports/${id}/close`, { outcome: "no_action" }))).toBe("already_done");
    expect((await d.minutes(t)).map((m) => m.player_id)).toEqual([ana.id]);
    expect(JSON.stringify((await ben.get("/v1/me/export")).body)).not.toMatch(/report"|harassed/);
  });
  it("pauses, without telling them it was a report", async () => {
    const { t, ben, id } = await reported();
    await t.op.does(`reports/${id}/close`, { outcome: "paused" });
    expect((await ben.get("/v1/me")).body.paused).toBe(true);
    const [m] = (await h.messages(ben.id)).filter((x) => x.template === "matching_on_hold");
    expect(m).toMatchObject({ params: {}, link: "/me" });
    expect((await d.queue(t, "paused")).items).toMatchObject([{ id: ben.id }]);
  });
  it("removes someone for good, calls off what was coming up, and doesn't let the same sign-in back", async () => {
    const { t, ben, cam, id } = await reported(), next = await d.match(t, ben, cam, { starts_at: "2026-12-26T15:00:00Z" }), offered = await d.offer(t, cam, ben, { state: "live" });
    await t.op.does(`reports/${id}/close`, { outcome: "removed" });
    expect(said(await ben.get("/v1/me"))).toBe("not_joined");
    expect(said(await ben.post("/v1/join", { marketId: t.marketId, homeFacilityId: `${t.marketId}-river`, firstName: "Ben", adult: true, band: "solid", yearsAway: "none" }))).toBe("already_joined");
    await h.runJob("offer_deadline", t.marketId);
    expect([(await d.row("match", next)).state, (await d.row("offer", offered)).state]).toEqual(["cancelled", "superseded"]);
    expect((await h.messages(cam.id)).map((m) => m.template)).toContain("match_off");
    expect(JSON.stringify(await h.messages(cam.id))).not.toMatch(/remov|report|Ben/);
    expect(await d.row("player", ben.id)).toMatchObject({ email: null, phone: null });
    expect(await h.sql`select outcome from commitment_event where match_id = ${next} and player_id = ${cam.id}`).toEqual([{ outcome: "not_their_doing" }]);
  });
});

describe("pausing and un-pausing", () => {
  it("lets a paused Player back in, looks for a match for them, and tells them", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people, asked = await d.match(t, ben, ana, { state: "asked", starts_at: "2026-12-26T15:00:00Z", answer_by: "2026-12-23T15:00:00Z", a_confirmed_at: null, b_confirmed_at: null });
    await t.op.does(`player/${ana.id}/pause`, { paused: true });
    expect((await d.row("match", asked)).state).toBe("expired");
    expect((await ana.get("/v1/me")).body.paused).toBe(true);
    expect(said(await t.op.does(`player/${ana.id}/pause`, { paused: false }))).toBe("ok");
    expect((await ana.get("/v1/me")).body.paused).toBe(false);
    expect(await h.sql`select 1 from search where player_id = ${ana.id}`).toHaveLength(1);
    expect((await h.messages(ana.id)).map((m) => m.template)).toEqual(["matching_on_hold", "matching_back"]);
    expect((await h.events("commitment_changed")).filter((e) => e.player_id === ana.id).map((e) => [e.props.from, e.props.to])).toEqual([["new", "paused"], ["paused", "new"]]);
  });
});

describe("a match by hand (story 81)", () => {
  const SAT = "2026-12-26T15:00:00Z";
  it("asks the second person, like any other ask", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people;
    const { body } = await t.op.does("matches", { askerId: ana.id, otherId: ben.id, startsAt: SAT, facilityId: `${t.marketId}-river`, bothAgreed: false });
    expect(await d.row("match", body.matchId)).toMatchObject({ state: "asked", source: "operator", a_id: ana.id, b_id: ben.id });
    expect((await h.messages(ben.id)).map((m) => m.template)).toEqual(["asked_to_play"]);
    expect(said(await ben.post(`/v1/matches/${body.matchId}/accept`))).toBe("ok");
    expect((await d.row("match", body.matchId)).state).toBe("scheduled");
  });
  it("is on at once when both have already said yes, and both are told", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people;
    const { body } = await t.op.does("matches", { askerId: ana.id, otherId: ben.id, startsAt: SAT, facilityId: `${t.marketId}-river`, bothAgreed: true });
    expect(await d.row("match", body.matchId)).toMatchObject({ state: "scheduled", source: "operator", a_confirmed_at: null });
    for (const [p, name] of [[ana, "Ben"], [ben, "Ana"]] as const) expect((await h.messages(p.id)).map((m) => [m.template, m.params.name])).toEqual([["ask_accepted", name]]);
  });
  it("takes a time as read off a clock in that town, summer or winter", async () => {
    const t = await d.town("Ana", "Ben", "Cam"), [ana, ben, cam] = t.people, make = async (other: typeof ben, startsAt: string) =>
      (await d.row("match", (await t.op.does("matches", { askerId: ana.id, otherId: other.id, startsAt, facilityId: `${t.marketId}-river`, bothAgreed: true })).body.matchId)).starts_at;
    expect(await make(ben, "2026-12-26T10:00")).toEqual(new Date("2026-12-26T15:00:00Z"));
    expect(await make(cam, "2026-12-27T10:00:00-05:00")).toEqual(new Date("2026-12-27T15:00:00Z"));
    expect(said(await t.op.does("policy", { basedOn: 1, doc: {}, from: "2026-12-22T09:30" }))).toBe("bad_input"); // half an hour ago there
    expect(said(await t.op.does("policy", { basedOn: 1, doc: {}, from: "2027-07-01T10:00" }))).toBe("ok");
    expect((await h.sql`select effective_from from policy where version = 2`)[0]!.effective_from).toEqual(new Date("2027-07-01T14:00:00Z"));
  });
  it("holds a match for this evening, which nobody could still confirm the evening before", async () => {
    const t = await d.town("Ana", "Ben"), [ana, ben] = t.people;
    const { body } = await t.op.does("matches", { askerId: ana.id, otherId: ben.id, startsAt: "2026-12-22T23:00:00Z", facilityId: `${t.marketId}-river`, bothAgreed: true });
    await h.runJob("confirm_release", t.marketId);
    expect((await d.row("match", body.matchId)).state).toBe("scheduled");
    for (const p of [ana, ben]) expect((await h.messages(p.id)).map((m) => m.template)).toContain("both_confirmed");
  });
  it("is refused in the Operator's words when it can't happen, and never says someone was blocked", async () => {
    const t = await d.town("Ana", "Ben", "Cam"), [ana, ben, cam] = t.people, make = (over: object) => t.op.does("matches", { askerId: ana.id, otherId: ben.id, startsAt: SAT, facilityId: `${t.marketId}-river`, bothAgreed: true, ...over });
    await ana.post("/v1/people/block", { matchId: await d.match(t, ana, ben) });
    await d.match(t, cam, ben, { starts_at: SAT });
    const no = [await make({}), await make({ otherId: cam.id }), await make({ askerId: cam.id, otherId: ana.id }), await make({ otherId: cam.id, startsAt: "2026-12-27T02:00:00Z", facilityId: `${t.marketId}-north` })];
    expect(no.map(said)).toEqual(["cant_pair", "cant_pair", "cant_pair", "cant_pair"]);
    expect(JSON.stringify(no.map((r) => r.body))).not.toMatch(/block|You already/);
    expect(said(await make({ askerId: "nobody" }))).toBe("not_found");
    expect(await h.sql`select 1 from match where market_id = ${t.marketId} and source = 'operator'`).toHaveLength(0);
  });
});

describe("courts (stories 84 and 121)", () => {
  it("changes only what was said, and answers with how many matches are still to be played there", async () => {
    const t = await d.town("Ana", "Ben"), court = `${t.marketId}-river`;
    await d.match(t, t.people[0], t.people[1], { starts_at: "2026-12-26T15:00:00Z" });
    expect(said(await t.op.does(`courts/${court}`, { change: {} }))).toBe("bad_input");
    expect((await t.op.does(`courts/${court}`, { change: { meetAt: "the clubhouse", limitMinutes: 60, active: false } })).body).toEqual({ matchesThere: 1 });
    expect((await t.op.get("/v1/operator/market")).body.courts.find((c: any) => c.id === court)).toEqual({ id: court, name: "Riverside Courts", meetAt: "the clubhouse", hasLights: true, surface: "hard", limitMinutes: 60, active: false });
  });
  it("takes a Player's word only when the Operator says so, and settles everyone who said the same", async () => {
    const t = await d.town("Ana", "Ben", "Cam"), [ana, ben, cam] = t.people, court = `${t.marketId}-river`, says = (p: typeof ana, field: string, value: string) => p.post(`/v1/courts/${court}/correction`, { field, value });
    expect((await says(ana, "has_lights", "no")).body).toEqual({ say: "Thanks. A person will check it." });
    await says(ben, "has_lights", "no"); await says(cam, "closed", "yes");
    const { items } = await d.queue(t, "courts");
    expect(items.map((x: any) => [x.title, x.note])).toEqual([["Riverside Courts has no lights", "Says Ana and 1 more."], ["Riverside Courts is closed", "Says Cam."]]);
    expect((await d.row("facility", court)).has_lights).toBe(true);
    await t.op.does(`corrections/${items[0].id}`, { use: true }); await t.op.does(`corrections/${items[1].id}`, { use: false });
    expect(await d.row("facility", court)).toMatchObject({ has_lights: false, active: true });
    expect((await h.sql`select state from court_correction where facility_id = ${court} order by player_id`).map((x) => x.state).sort()).toEqual(["accepted", "accepted", "rejected"]);
    expect((await d.queue(t, "courts")).count).toBe(0);
    expect(said(await t.op.does(`corrections/${items[0].id}`, { use: true }))).toBe("already_done");
  });
  it("takes nothing but the choices, about a court in their own Market", async () => {
    const t = await d.town("Ana"), u = await d.town("Ben"), [ana] = t.people;
    for (const body of [{ field: "surface", value: "mud" }, { field: "name", value: "x" }, { field: "limit_minutes", value: "75" }]) expect(said(await ana.post(`/v1/courts/${t.marketId}-oak/correction`, body))).toBe("bad_input");
    expect(said(await ana.post(`/v1/courts/${u.marketId}-oak/correction`, { field: "closed", value: "yes" }))).toBe("not_found");
    for (const [field, value, column, now] of [["surface", "clay", "surface", "clay"], ["limit_minutes", "90", "limit_minutes", 90], ["limit_minutes", "none", "limit_minutes", null], ["closed", "yes", "active", false]] as const) {
      await ana.post(`/v1/courts/${t.marketId}-oak/correction`, { field, value });
      await t.op.does(`corrections/${(await d.queue(t, "courts")).items[0].id}`, { use: true });
      expect((await d.row("facility", `${t.marketId}-oak`))[column]).toBe(now);
    }
  });
});

describe("the Market's own settings (story 118)", () => {
  it("turns Offers that go out by themselves on and off without a release", async () => {
    const t = await d.town("Ana");
    await t.op.does("market", { autoOffers: true, reviewOneIn: 10 });
    expect((await t.op.get("/v1/operator/market")).body).toMatchObject({ id: t.marketId, autoOffers: true, reviewOneIn: 10, markets: [{ id: t.marketId, name: "Riverside" }] });
  });
});
