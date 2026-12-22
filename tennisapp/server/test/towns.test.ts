import { beforeEach, describe, expect, it } from "vitest";
import { makeOperator, openTowns } from "../src/towns.js";
import { harness } from "./harness.js";

const h = await harness();
const town = { id: "maplewood", name: "Maplewood", timezone: "America/Chicago", courts: [
  { id: "maplewood-park", name: "Memorial Park", lat: 40.73, lon: -74.27, lights: true, meetAt: "the clubhouse" },
  { id: "maplewood-school", name: "High School Courts", lat: 40.74, lon: -74.28, lights: false }] };

describe("opening a town from towns.json", () => {
  beforeEach(async () => { await h.sql`truncate market cascade`; });

  it("shows up for people who haven't signed up yet, however often it is run", async () => {
    await openTowns(h.sql, [town]); await openTowns(h.sql, [town]);
    const { body } = await (await h.visitor()).get("/v1/places");
    expect(body.markets).toEqual([{ id: "maplewood", name: "Maplewood", players: null, facilities: [
      { id: "maplewood-school", name: "High School Courts", lights: false }, { id: "maplewood-park", name: "Memorial Park", lights: true }] }]);
  });
  it("corrects a court, and closes one that was taken out of the file without losing it", async () => {
    await openTowns(h.sql, [town]);
    await openTowns(h.sql, [{ ...town, courts: [{ ...town.courts[0], name: "Memorial Park Courts" }] }]);
    expect(await h.sql`select id, name, active from facility order by id`).toEqual([
      { id: "maplewood-park", name: "Memorial Park Courts", active: true }, { id: "maplewood-school", name: "High School Courts", active: false }]);
  });
  it.each([
    ["a made-up timezone", { ...town, timezone: "America/Maplewood" }, /timezone/],
    ["no courts", { ...town, courts: [] }, /courts/],
    ["a place outside the United States", { ...town, courts: [{ ...town.courts[0], lat: 51.5, lon: -0.1 }] }, /lon/],
  ])("refuses %s and changes nothing", async (_what, bad, why) => {
    await expect(openTowns(h.sql, [town, { ...bad, id: "other" }])).rejects.toThrow(why);
    expect(await h.sql`select 1 from market`).toHaveLength(0);
  });
  it("won't take a court from another town", async () => {
    await openTowns(h.sql, [town]);
    await expect(openTowns(h.sql, [{ ...town, id: "other", name: "Other" }])).rejects.toThrow(/maplewood-park/);
    expect(await h.sql`select id from market`).toEqual([{ id: "maplewood" }]);
  });
});

describe("making someone the Operator", () => {
  it("works once they have signed in, for every town, and opens the Operator's pages to them", async () => {
    await h.sql`truncate market cascade`; await openTowns(h.sql, [town]);
    // Supabase keeps sign-ins in auth.users; here it is a stand-in with the columns we read.
    await h.sql`create schema if not exists auth`; await h.sql`create table if not exists auth.users (id uuid, email text)`;
    const id = "0b6f7f0e-3a52-4a39-9d43-8f1c2d3e4f50", boss = await h.visitor(id);
    await expect(makeOperator(h.sql, "boss@example.test")).rejects.toThrow(/sign in/i);
    expect((await boss.get("/v1/operator/today")).status).not.toBe(200);
    await h.sql`insert into auth.users values (${id}, 'boss@example.test')`;
    expect(await makeOperator(h.sql, " Boss@Example.test ")).toBe(1); expect(await makeOperator(h.sql, "boss@example.test")).toBe(0);
    expect(await h.sql`select auth_subject, market_id from operator`).toEqual([{ auth_subject: id, market_id: "maplewood" }]);
  });
});
