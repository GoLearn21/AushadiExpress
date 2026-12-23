/** What someone's record becomes, seen through the matches that make it (ticket 29, ADR-038). */
import { describe, expect, it } from "vitest";
import { harness, TUESDAY, type Person } from "./harness.js";
import { scene, said } from "./matches.setup.js";

const h = await harness();
const { town, match, photo, outcome, told, row } = scene(h);
const noShow = async (accused: Person, reporter: Person, startsAt: string) => {
  const id = await match(reporter, accused, { starts_at: startsAt });
  h.setTime(new Date(Date.parse(startsAt) + 30 * 60_000).toISOString());
  expect(said(await reporter.post(`/v1/matches/${id}/no-show`))).toBe("ok");
  h.setTime(new Date(Date.parse(startsAt) + 73 * 3_600_000).toISOString());
  return id;
};
const record = (p: Person, against: Person[], outcome: string, at: string) => Promise.all(against.map(async (o) => {
  const id = await match(p, o, { state: "confirmed", starts_at: at });
  await h.sql`insert into commitment_event ${h.sql({ id, player_id: p.id, opponent_id: o.id, match_id: id, outcome, said_by: "both", at })}`;
}));

describe("a no-show", () => {
  it("counts only after they were told and had 72 hours, and says who said so", async () => {
    const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
    const id = await match(ada, bo);
    h.setTime("2026-12-26T15:30:00Z");
    await ada.post(`/v1/matches/${id}/no-show`);
    expect(await told(bo)).toEqual(["no_show_reported"]);
    h.setTime("2026-12-29T15:29:00Z");
    expect(await h.runJob("no_show_counts", marketId)).toBe(0);
    expect(await outcome(id, bo)).toBeUndefined();
    h.setTime("2026-12-29T15:30:00Z");
    expect(await h.runJob("no_show_counts", marketId)).toBe(1);
    expect(await outcome(id, bo)).toMatchObject({ outcome: "no_show", said_by: "clock" });
    expect(await outcome(id, ada)).toMatchObject({ outcome: "not_their_doing" });
    expect(await h.runJob("no_show_counts", marketId)).toBe(0);
    h.setTime(TUESDAY);
  });

  it("twice in a year pauses someone, tells them and the Operator, and takes back what they had asked", async () => {
    const { marketId, people: [ada, bo, cy, di] } = await town("Ada", "Bo", "Cy", "Di");
    await noShow(bo, ada, "2027-02-06T15:00:00Z");
    await h.runJob("no_show_counts", marketId);
    expect((await bo.get("/v1/me")).body.paused).toBe(false);
    await noShow(bo, cy, "2027-03-06T15:00:00Z");
    const mine = await match(bo, di, { state: "asked", starts_at: "2027-03-20T15:00:00Z", answer_by: "2027-03-19T15:00:00Z" });
    const theirs = await match(di, bo, { state: "asked", starts_at: "2027-03-27T15:00:00Z", answer_by: "2027-03-19T15:00:00Z" });
    await h.runJob("no_show_counts", marketId);
    expect((await bo.get("/v1/me")).body.paused).toBe(true);
    expect(await told(bo)).toContain("matching_paused");
    expect((await h.messages("operator")).filter((m) => m.template === "op_paused" && m.params.player === bo.id)).toHaveLength(1);
    expect((await h.events("commitment_changed")).filter((e) => e.player_id === bo.id).map((e) => e.props)).toEqual([{ from: "new", to: "paused", policy_version: 1 }]);
    expect([(await row(mine)).state, (await row(theirs)).state]).toEqual(["cancelled", "expired"]);
    // A third while we're still talking about it is not a new pause.
    const third = await noShow(bo, di, "2027-03-13T15:00:00Z");
    await h.runJob("no_show_counts", marketId);
    expect((await outcome(third, bo))!.outcome).toBe("no_show");
    expect((await told(bo)).filter((t) => t === "matching_paused")).toHaveLength(1);
    // The other person hears nothing about why.
    expect(await told(di)).toEqual([]);
    expect((await di.get(`/v1/matches/${theirs}`)).body).toMatchObject({ headline: "No answer from Bo", opponent: { standing: "New to Rally" } });
    h.setTime(TUESDAY);
  });

  it("fourteen months apart pauses nobody", async () => {
    const { marketId, people: [ada, bo, cy] } = await town("Ada", "Bo", "Cy");
    await noShow(bo, ada, "2027-01-09T15:00:00Z");
    await h.runJob("no_show_counts", marketId);
    await noShow(bo, cy, "2028-03-11T15:00:00Z");
    await h.runJob("no_show_counts", marketId);
    expect((await bo.get("/v1/me")).body.paused).toBe(false);
    h.setTime(TUESDAY);
  });
});

describe("the mark", () => {
  it("is earned with enough kept matches and remembered with its policy version", async () => {
    const { marketId, people: [ada, bo, cy, di] } = await town("Ada", "Bo", "Cy", "Di");
    await record(ada, [bo, cy, di, bo, cy, di, bo, cy, di], "played", "2026-12-20T15:00:00Z");
    // The next thing recorded for her, which counts neither way, is when it is noticed.
    const silent = await match(ada, bo, { a_confirmed_at: "2026-12-25T20:00:00Z" });
    h.setTime("2026-12-26T01:00:00Z");
    await h.runJob("confirm_release", marketId);
    expect((await h.sql`select mark_held, mark_policy_version from player where id = ${ada.id}`)[0]).toEqual({ mark_held: true, mark_policy_version: 1 });
    expect((await bo.get(`/v1/matches/${silent}`)).body.opponent).toMatchObject({ standing: "Reliable", reliable: true });
    h.setTime(TUESDAY);
  });
});

it("is easier to keep than to earn: the same record keeps it for one who has it, and doesn't earn it for one who hasn't", async () => {
  const { marketId, people } = await town("Ada", "Bo", "Cy", "Di", "Eve"), [ada, bo, cy, di, eve] = people as Person[];
  for (const p of [ada!, eve!]) await record(p, [bo!, cy!, di!, bo!, cy!, di!, bo!], "played", "2026-12-20T15:00:00Z");
  await h.sql`update player set mark_held = true where id = ${ada!.id}`;
  const ids = [await match(ada!, bo!, { b_confirmed_at: "2026-12-25T20:00:00Z" }), await match(eve!, bo!, { b_confirmed_at: "2026-12-25T20:00:00Z", starts_at: "2026-12-26T18:00:00Z" })];
  h.setTime("2026-12-26T01:00:00Z");
  expect(await h.runJob("confirm_release", marketId)).toBe(2);
  expect(await Promise.all(ids.map(async (id) => (await bo!.get(`/v1/matches/${id}`)).body.opponent.standing))).toEqual(["Reliable", "7 matches on Rally"]);
  expect((await h.sql`select mark_held from player where id in (${ada!.id}, ${eve!.id}) order by first_name`).map((x) => x.mark_held)).toEqual([true, false]);
  h.setTime(TUESDAY);
});

it("nobody but the Player can see their misses", async () => {
  const { marketId, people: [ada, bo] } = await town("Ada", "Bo");
  await noShow(bo, ada, "2027-04-03T15:00:00Z");
  await h.runJob("no_show_counts", marketId);
  await photo(bo);
  const id = await match(ada, bo, { starts_at: "2027-04-17T15:00:00Z" });
  const seen = JSON.stringify([(await ada.get("/v1/matches")).body, (await ada.get(`/v1/matches/${id}`)).body]);
  expect(seen).not.toMatch(/no.?show|missed|rate|expected|kept|"mu"|@|paused/i);
  expect(seen).toContain("New to Rally");
  h.setTime(TUESDAY);
});
