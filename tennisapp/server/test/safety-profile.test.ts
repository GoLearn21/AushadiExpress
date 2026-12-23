/** What a visitor sees before joining, changing your own details, and inviting (tickets 06, 18). */
import { describe, expect, it } from "vitest";
import { harness } from "./harness.js";

const h = await harness();
await h.market();

describe("looking around before signing up (stories 1, 7)", () => {
  const places = async () => (await h.call("GET", "/v1/places", {})).body.markets;
  it("shows the courts, and no player count while it is too small to be worth saying", async () => {
    await h.player("Ada");
    expect(await places()).toEqual([{ id: "riverside", name: "Riverside", players: null, facilities: [
      { id: "riverside-north", name: "Northside Park", lights: false }, { id: "riverside-oak", name: "Oak Hill Park", lights: true }, { id: "riverside-river", name: "Riverside Courts", lights: true },
    ] }]);
  });
  it("rounds the count down, and leaves out people who left, are paused, or were made up", async () => {
    const id = await h.market("harbor");
    const count = async () => (await places()).find((m: { id: string }) => m.id === id).players;
    const people = [];
    for (let i = 0; i < 11; i++) people.push(await h.player("Bo", { marketId: id }));
    expect(await count()).toBeNull();
    people.push(await h.player("Bo", { marketId: id }));
    expect(await count()).toBe("about 10");
    for (let i = 0; i < 8; i++) people.push(await h.player("Bo", { marketId: id }));
    expect(await count()).toBe("about 20");
    await h.sql`update player set paused_at = now() where id = ${people[0]!.id}`;
    expect(await count()).toBe("about 10");
    await h.sql`update player set paused_at = null, synthetic = true where id = ${people[0]!.id}`;
    expect(await count()).toBe("about 10");
  });
  it("leaves out test Markets and closed courts", async () => {
    await h.market("lab");
    await h.sql`update market set synthetic = true where id = 'lab'`;
    await h.market("closed");
    await h.sql`update facility set active = false where market_id = 'closed'`;
    expect((await places()).map((m: { id: string }) => m.id)).not.toEqual(expect.arrayContaining(["lab"]));
    expect((await places()).map((m: { id: string }) => m.id)).not.toEqual(expect.arrayContaining(["closed"]));
  });
});

describe("changing your details", () => {
  it("changes only what was sent, and answers with the new profile", async () => {
    const ada = await h.player("Ada");
    const r = await ada.post("/v1/me", { homeFacilityId: "riverside-oak", maxTravelMinutes: 45 });
    expect(r.body).toMatchObject({ firstName: "Ada", home: { id: "riverside-oak", name: "Oak Hill Park" }, maxTravelMinutes: 45 });
    await ada.post("/v1/me", { firstName: "Adele" });
    expect((await ada.get("/v1/me")).body).toMatchObject({ firstName: "Adele", home: { id: "riverside-oak" }, maxTravelMinutes: 45 });
  });
  it("refuses a court somewhere else, a name that is a message, and a trip across the country", async () => {
    await h.market("uptown");
    const ada = await h.player("Ada");
    expect((await ada.post("/v1/me", { homeFacilityId: "uptown-river" })).body.error.code).toBe("not_found");
    for (const bad of [{ firstName: "call 555 0100" }, { maxTravelMinutes: 500 }]) expect((await ada.post("/v1/me", bad)).body.error.code).toBe("bad_input");
  });
  it("lets someone correct the level they gave until a match has counted", async () => {
    const ada = await h.player("Ada", { band: "steady" });
    const r = await ada.post("/v1/me/level", { band: "sharp", yearsAway: "over_five" });
    expect(r.body).toMatchObject({ band: "sharp", level: { sure: false } });
    // Sharp is 4.0, less half a level for five years away.
    expect((await h.sql`select mu, seed_mu, matches_counted from player where id = ${ada.id}`)[0]).toEqual({ mu: 3.5, seed_mu: 3.5, matches_counted: 0 });
    await h.sql`update player set matches_counted = 1 where id = ${ada.id}`;
    expect((await ada.post("/v1/me/level", { band: "match_tough" })).body.error.code).toBe("level_from_matches");
    expect((await ada.get("/v1/me")).body.band).toBe("sharp");
  });
});

describe("inviting someone (story 116)", () => {
  it("gives a link nobody could guess, which shows who sent it and where, and nothing else", async () => {
    const ada = await h.player("Ada");
    const { body } = await ada.post("/v1/invite"), again = (await ada.post("/v1/invite")).body;
    expect(body.code).toMatch(/^[\w-]{12}$/);
    expect(again.code).not.toBe(body.code);
    expect(body.path).toBe(`/i/${body.code}`);
    expect((await h.call("GET", `/v1/invite/${body.code}`, {})).body).toEqual({ firstName: "Ada", market: "Riverside" });
    expect((await h.call("GET", "/v1/invite/nothing", {})).status).toBe(404);
    const bo = await h.player("Bo", { inviteCode: body.code });
    expect((await h.sql`select invited_by from player where id = ${bo.id}`)[0]!.invited_by).toBe(ada.id);
  });
  it("runs out after ten in a day", async () => {
    const ada = await h.player("Ada");
    for (let i = 0; i < 10; i++) expect((await ada.post("/v1/invite")).status).toBe(200);
    expect((await ada.post("/v1/invite")).body.error.code).toBe("too_often");
  });
});
