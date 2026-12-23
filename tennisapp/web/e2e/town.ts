/** For the conversation and the matches it leads to: two people in a town of their own, and a phone that loses its signal. */
import type { Page, Route } from "@playwright/test";
import type { Stack } from "./help.js";

const HOUR = 3_600_000;
export const heading = (p: Page, name: string | RegExp) => p.getByRole("heading", { level: 1, name });
export const tap = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" }).click();

/** A town of their own where it is always just after noon, so no test cares what time it really is. */
export async function pair(rally: Stack, a = "Ada", b = "Maya") {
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
/** Only this phone loses the server: the others share it. "lost" is the cruel one: it arrives, and the answer doesn't come back. */
export async function signal(page: Page, is: "ok" | "none" | "lost") {
  await page.unroute("**/api/**");
  if (is === "ok") return;
  // A route left over from a page that has gone is no concern of anybody's.
  await page.route("**/api/**", async (r: Route) => { if (is === "lost" && r.request().method() === "POST") await r.fetch().catch(() => {}); await r.abort().catch(() => {}); });
}
