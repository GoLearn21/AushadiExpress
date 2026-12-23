import { SignJWT, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { harness } from "./harness.js";

const h = await harness();
await h.market();
const joining = { marketId: "riverside", homeFacilityId: "riverside-river", firstName: "Ada", adult: true, band: "solid", yearsAway: "two_to_five" };

describe("signing in (ticket 02)", () => {
  it("refuses no token, a stranger's token, an expired one and one meant for something else", async () => {
    const other = await generateKeyPair("ES256");
    const forged = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "test" }).setIssuer("https://test.supabase.co/auth/v1").setSubject("x").setAudience("authenticated").setExpirationTime("1h").sign(other.privateKey);
    const unsigned = `${btoa('{"alg":"none"}')}.${btoa('{"sub":"x","iss":"https://test.supabase.co/auth/v1","aud":"authenticated"}')}.`;
    for (const t of ["", forged, unsigned, await h.token("x", { expires: "-1m" }), await h.token("x", { audience: "anon" })]) {
      const r = await h.as("x", t).get("/v1/me");
      expect([r.status, r.body.error.code]).toEqual([401, "signed_out"]);
    }
  });
  it("tells a signed-in stranger to finish joining", async () => {
    const r = await (await h.visitor()).get("/v1/me");
    expect([r.status, r.body.error.code]).toEqual([403, "not_joined"]);
  });
});

describe("joining (tickets 02, 06)", () => {
  it("starts someone below the level they remember, and shows a range instead of a number", async () => {
    const v = await h.visitor();
    expect((await v.post("/v1/join", joining)).status).toBe(200);
    const { body } = await v.get("/v1/me");
    expect(body).toMatchObject({ firstName: "Ada", band: "solid", home: { name: "Riverside Courts" }, level: { sure: false } });
    expect(body.level).not.toHaveProperty("level");
    expect((body.level.from + body.level.to) / 2).toBeLessThan(3.5);
    expect(body.level.to - body.level.from).toBeLessThanOrEqual(1.05);
    const [e] = await h.events("joined");
    expect(e!.props).toMatchObject({ band: "solid", years_away: "two_to_five" });
  });
  it("is for adults", async () => {
    const r = await (await h.visitor()).post("/v1/join", { ...joining, adult: false });
    expect([r.status, r.body.error.code]).toEqual([403, "adults_only"]);
  });
  it("happens once", async () => {
    const v = await h.visitor();
    await v.post("/v1/join", joining);
    expect((await v.post("/v1/join", joining)).body.error.code).toBe("already_joined");
  });
  it.each(["", "call me on 555 0100", "<b>Ada</b>", "http://x.test", "A".repeat(25)])("does not take %j as a first name", async (firstName) => {
    expect((await (await h.visitor()).post("/v1/join", { ...joining, firstName })).body.error.code).toBe("bad_input");
  });
  it("takes a typed level instead of a card", async () => {
    const v = await h.visitor();
    await v.post("/v1/join", { ...joining, band: null, declaredLevel: 4.0, yearsAway: "none" });
    expect((await v.get("/v1/me")).body.band).toBe("sharp");
  });
});

describe("your own profile screen", () => {
  it("says how many matches the level comes from, and where your photo is, afresh each time you change it", async () => {
    const ada = await h.player("Ada");
    expect((await ada.get("/v1/me")).body).toMatchObject({ matchesCounted: 0, photo: null });
    const picture = Buffer.from("UklGRhwAAABXRUJQVlA4TA8AAAAvF8AHAAcQ/Y/+ByKi/wEA", "base64");
    expect((await ada.upload("/v1/me/photo", picture, "image/webp")).status).toBe(200);
    const first = (await ada.get("/v1/me")).body.photo;
    expect((await ada.get(first)).status).toBe(200);
    h.setTime("2026-12-22T15:01:00Z");
    await ada.upload("/v1/me/photo", picture, "image/webp");
    expect((await ada.get("/v1/me")).body.photo).not.toBe(first);
  });
});

describe("repeating a request (ticket 02)", () => {
  it("returns the first answer and changes nothing again", async () => {
    const v = await h.visitor();
    const [one, two] = await Promise.all([v.post("/v1/join", joining, "same-key-1"), v.post("/v1/join", joining, "same-key-1")]);
    expect(one.status).toBe(200);
    expect(two.body).toEqual(one.body);
    const [row] = await h.sql`select count(*)::int as n from player where auth_subject = ${v.subject}`;
    expect(row!.n).toBe(1);
  });
  it("refuses a key used for something different, and a change without one", async () => {
    const v = await h.visitor();
    await v.post("/v1/join", joining, "same-key-2");
    expect((await v.post("/v1/join", { ...joining, firstName: "Bo" }, "same-key-2")).body.error.code).toBe("key_reused");
    expect((await v.post("/v1/join", joining, "")).body.error.code).toBe("key_missing");
  });
  it("lets someone try again after a refusal with the same key", async () => {
    const v = await h.visitor();
    expect((await v.post("/v1/join", { ...joining, homeFacilityId: "nowhere" }, "same-key-3")).status).toBe(404);
    expect((await v.post("/v1/join", joining, "same-key-3")).status).toBe(200);
  });
});
