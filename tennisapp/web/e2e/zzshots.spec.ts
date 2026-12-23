/** Matches: asked, agreed, confirmed, played, scored, asked again. */
import type { Page, Route } from "@playwright/test";
import { expect, test, type Member, type Stack } from "./help.js";

const HOUR = 3_600_000;
const heading = (p: Page, name: string | RegExp) => p.getByRole("heading", { level: 1, name });
const tap = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).click();

/** A town of their own where it is always just after noon, so no test cares what time it really is. */
async function pair(rally: Stack, a = "Ada", b = "Maya") {
  const id = `t-${Math.random().toString(36).slice(2, 10)}`, off = 12 - new Date().getUTCHours(), tz = `Etc/GMT${off === 0 ? "" : off < 0 ? `+${-off}` : `-${off}`}`;
  await rally.sql("insert into market (id, name, timezone) values ($1, 'Riverside', $2)", id, tz);
  await rally.sql(`insert into facility (id, market_id, name, has_lights, lat, lon, meet_at) values ($1, $3, 'Riverside Courts', true, 40.80, -73.97, 'the gate by court 1'), ($2, $3, 'Oak Hill Park', true, 40.83, -73.95, 'the main gate')`, `${id}-river`, `${id}-oak`, id);
  const join = { marketId: id, homeFacilityId: `${id}-river` }, one = await rally.member(a, join), two = await rally.member(b, join);
  // Noon there today, moved by whole hours.
  const [{ noon }] = await rally.sql<{ noon: string }>("select date_trunc('day', now() at time zone $1) + interval '12 hours' as noon", tz) as [{ noon: string }];
  const at = (hours: number) => new Date(Date.parse(noon) - off * HOUR + hours * HOUR).toISOString();
  return { a: one, b: two, town: id, at,
    match: (hours: number, over: object = {}) => rally.match(one, two, { market_id: id, facility_id: `${id}-river`, starts_at: at(hours), ...over }) };
}
const both = (at: string) => ({ a_confirmed_at: at, b_confirmed_at: at });
const freeAllDay = (rally: Stack, ...people: Member[]) => Promise.all(people.flatMap((p) => [0, 1, 2, 3, 4, 5, 6].map((d) =>
  rally.sql("insert into availability (id, player_id, weekday, from_minute, to_minute, created_at) values ($1, $2, $3, 480, 1260, now())", `${p.id}-${d}`, p.id, d))));
const photo = (rally: Stack, ...people: Member[]) => Promise.all(people.map((p) => rally.sql("insert into player_photo (player_id, bytes) values ($1, '\\x01')", p.id)));
/** Only this phone loses the server: the others share it. "lost" is the cruel one: it arrives, and the answer doesn't come back. */
async function signal(page: Page, is: "ok" | "none" | "lost") {
  await page.unroute("**/api/**");
  if (is === "ok") return;
  // A route left over from a page that has gone is no concern of anybody's.
  await page.route("**/api/**", async (r: Route) => { if (is === "lost" && r.request().method() === "POST") await r.fetch().catch(() => {}); await r.abort().catch(() => {}); });
}
async function enter(page: Page, ...games: number[]) {
  for (const g of games) await tap(page, `${g} games`);
  await tap(page, "Next");
}

  const offered = async (rally: Stack, town: Awaited<ReturnType<typeof pair>>, over: object = {}) => {
    const row = { id: `o-${Math.random().toString(36).slice(2, 12)}`, market_id: town.town, seeker_id: town.a.id, candidate_id: town.b.id, facility_id: `${town.town}-oak`, starts_at: town.at(70), minutes: 90, score: 1, reasons: [], policy_version: 0, state: "live", answer_by: town.at(33), created_at: town.at(-1), ...over };
    await rally.sql(`insert into offer (${Object.keys(row).join(", ")}) values (${Object.keys(row).map((_, i) => `$${i + 1}`).join(", ")})`, ...Object.values(row));
    await freeAllDay(rally, town.a, town.b);
    return row.id;
  };

const D = "/tmp/claude-0/s/514772224519/scratchpad/matches";
const sizes = [["light", 390, 844, "light"], ["dark", 390, 844, "dark"], ["small", 320, 568, "light"]] as const;
for (const [tag, width, height, colorScheme] of sizes) test.describe(tag, () => {
  test.use({ viewport: { width, height }, colorScheme, deviceScaleFactor: 1 });
  if (tag === "small") test("big", async ({ rally }) => {
    const { a, match, at } = await pair(rally, "Ada", "Maximiliana"), p = a.page, id = await match(1, both(at(-20))), pl = await match(-3, both(at(-20)));
    const paths = { list: "/matches", ticket: `/match/${id}`, board: `/match/${pl}/score`, report: `/match/${id}/report` };
    for (const [n, path] of Object.entries(paths)) { await p.goto(path); await p.addStyleTag({ content: "html { font-size: 200% }" }); await p.waitForTimeout(700); await p.screenshot({ path: `${D}/big-${n}.png`, fullPage: true }); }
  });
  test("shots", async ({ rally }) => {
    test.setTimeout(110000);
    const t = await pair(rally, "Ada", "Maya"), { a, b, match, at } = t, p = a.page;
    p.on("pageerror", (e) => console.log("ERR", e.message));
    const shot = async (name: string, full = true) => { await p.waitForTimeout(650); const w = await p.evaluate(() => document.documentElement.scrollWidth); if (w > width) console.log("WIDE", tag, name, w); await p.screenshot({ path: `${D}/${tag}-${name}.png`, fullPage: full }); };
    await p.goto("/matches"); await p.getByText("No matches yet").waitFor(); await shot("list-empty");
    await p.goto("/offer"); await heading(p, /Nobody/).waitFor(); await shot("offer-none");
    await offered(rally, t, { reasons: [{ template: "both_free", params: { weekday: 5, part: "afternoon" } }, { template: "around_level", params: {} }, { template: "minutes_apart", params: { minutes: 4 } }] });
    await photo(rally, a);
    await rally.sql("update player set phone = '+12125550123' where id = $1", b.id);
    await p.goto("/offer"); await p.getByRole("button", { name: "Ask Maya" }).waitFor(); await shot("offer");
    await tap(p, "Not this one"); await shot("offer-no", false); await tap(p, "Go back");
    const asked = await match(118, { state: "asked", answer_by: at(20), a_id: b.id, b_id: a.id });
    const on = await match(70), today = await match(6, both(at(-18))), played = await match(-3, both(at(-20))), waiting = await match(94, { state: "asked", answer_by: at(20) });
    const result = { outcome: "completed", sets: [[6, 4], [3, 6], [6, 3]], winner: 0 }, old = await match(-26, { state: "confirmed", resolution: "mutual", result }), late = await match(1, both(at(-20))), conf = await match(23);
    await match(-90, { state: "declined", closed_at: at(-99) });
    await p.goto("/matches"); await p.getByText("Waiting for you").waitFor(); await shot("list");
    for (const [n, id] of Object.entries({ asked, on, today, waiting, old, late, conf })) { await p.goto(`/match/${id}`); await p.locator(".ticket").waitFor(); await shot(`ticket-${n}`); }
    await p.goto(`/match/${today}`); await tap(p, "Call it off"); await shot("cancel", false); await tap(p, "Keep the match");
    await p.goto(`/match/${late}`); await tap(p, "I'm running late"); await shot("late", false);
    await p.goto(`/match/${on}/report`); await p.getByRole("link", { name: "Call 911" }).waitFor(); await shot("report");

    await p.goto(`/match/${old}/score`); await p.getByText(/^Same time/).waitFor(); await tap(p, "Pick another time"); await shot("agreed");
    await p.goto(`/match/${played}/score`); await tap(p, "6 games"); await tap(p, "4 games"); await tap(p, "6 games"); await shot("board", false); await shot("board-full");
    await tap(p, "3 games"); await tap(p, "Next"); await shot("check");
    await signal(p, "none"); await tap(p, "Send"); await heading(p, "Waiting for signal").waitFor(); await shot("queued"); await p.goto("/matches"); await p.locator(".queue .card").waitFor(); await shot("list-offline"); await p.goto(`/match/${on}`); await p.locator(".stale").waitFor(); await shot("ticket-stale");
    await signal(p, "ok");
    await b.post(`/v1/matches/${played}/score`, { score: { outcome: "completed", sets: [[6, 4], [6, 3]] } });
    await p.goto(`/match/${played}/score`); await heading(p, /You've both/).waitFor(); await shot("reversed");
    await tap(p, "Mine is right"); await heading(p, /don't match/).waitFor(); await shot("disputed");
    const m2 = await match(-5, both(at(-20))); await b.post(`/v1/matches/${m2}/score`, { score: { outcome: "retired", sets: [[6, 4], [3, 2]], whoStopped: "them" } });
    await p.goto(`/match/${m2}/score`); await tap(p, "That's right").catch(() => {}); 
    const m3 = await match(-6, both(at(-20))); await b.post(`/v1/matches/${m3}/score`, { score: { outcome: "completed", sets: [[6, 4], [6, 3]] } });
    await p.goto(`/match/${m3}/score`); await heading(p, /says you lost/).waitFor(); await shot("theirs");
    await p.goto(`/match/${on}/report`); await tap(p, "Tell Rally"); await heading(p, "It's done").waitFor(); await shot("report-done");
  });
});
