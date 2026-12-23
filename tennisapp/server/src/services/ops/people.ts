/** One Player's page, finding someone, and the Market's own settings: what the Operator reads before doing anything. */
import { standingLabel } from "@rally/domain/voice/speech";
import type { ScoreReport } from "@rally/domain/canon";
import { BANDS, type Band } from "@rally/domain/rating";
import type { OperatorCtx } from "../../capability.js";
import { render, type Template } from "../../notify.js";
import { refuse } from "../../refusal.js";
import { clock } from "../../words.js";
import { DAY_NAMES } from "../availability.js";
import { commitmentOf } from "../commitment.js";
import { armOf } from "../metrics.js";
import { REPORT_WORDS, channelWords, scoreSaid, when } from "./say.js";

type Who = { id: string; firstName: string };
const LATELY = 20, PAGE = 50;

export type Moment = { at: string; when: string; kind: "event" | "message" | "support" | "problem"; what: string; reqId: string; matchId: string | null; more: object };
export type PlayerPage = {
  id: string; firstName: string; joined: string; home: string; maxTravelMinutes: number; hasPhone: boolean; paused: string | null; left: boolean;
  times: string[];
  level: { band: string; now: number; giveOrTake: number; matchesCounted: number };
  commitment: { standing: string; kept: number; counted: number; noShows: number; misses: Array<{ matchId: string; what: string; when: string; with: Who }> };
  matches: Array<{ id: string; with: Who; when: string; court: string; state: string; score: string | null }>;
  offers: Array<{ id: string; with: Who; when: string; state: string; whyNot: string | null }>;
  reports: Array<{ id: string; title: string; when: string; state: string; outcome: string | null }>;
  timeline: { moments: Moment[]; /** Send back as `before` for what came earlier. */ next: string | null };
};

const plain = (word: string) => { const w = word.replaceAll("_", " "); return w[0]!.toUpperCase() + w.slice(1); };
const MISSES: Record<string, string> = { cancelled: "Called it off", went_silent: "Didn't confirm", no_show: "Didn't come" };

export async function player(ctx: OperatorCtx, { id, before }: { id: string; before: Date | null }): Promise<PlayerPage> {
  const { sql, now, market: { timezone: tz } } = ctx, at = (d: Date) => when(d, now, tz);
  const [p] = await sql<{ first_name: string; created_at: Date; home: string; max_travel_minutes: number; has_phone: boolean; paused_at: Date | null; deleted_at: Date | null; band: Band; mu: number; phi: number; matches_counted: number }[]>`
    select p.first_name, p.created_at, f.name as home, p.max_travel_minutes, p.phone is not null as has_phone, p.paused_at, p.deleted_at, p.band, p.mu, p.phi, p.matches_counted
    from player p join facility f on f.id = p.home_facility_id where p.id = ${id} and p.market_id = ${ctx.marketId}`;
  if (!p) refuse("not_found");
  const them = sql`jsonb_build_object('id', t.id, 'firstName', t.first_name)`, other = sql`join player t on t.id = case when m.a_id = ${id} then m.b_id else m.a_id end`;
  const times = await sql<{ weekday: number | null; date: Date | null; from: number; to: number }[]>`select weekday, on_date as date, from_minute as from, to_minute as to from availability where player_id = ${id} and strength <> 'soft' order by on_date nulls first, weekday, from_minute`;
  const record = (await commitmentOf(ctx, [id])).get(id)!;
  const misses = await sql<{ match_id: string; outcome: string; at: Date; notice: number | null; with: Who }[]>`select c.match_id, c.outcome, c.at, c.notice_hours as notice, ${them} as with from commitment_event c join match m on m.id = c.match_id ${other}
    where c.player_id = ${id} and c.superseded_at is null and c.outcome = any(${Object.keys(MISSES)})
      and (c.notice_hours is null or c.notice_hours < ${Math.max(...ctx.policy.commitment.ladder.map((r) => r.underHours))}) order by c.at desc, c.id limit ${LATELY}`;
  const matches = await sql<{ id: string; with: Who; starts_at: Date; court: string; state: string; resolution: string | null; result: ScoreReport | null; names: [string, string] }[]>`
    select m.id, ${them} as with, m.starts_at, f.name as court, m.state, m.resolution, m.result, case when m.a_id = ${id} then array[${p.first_name}, t.first_name] else array[t.first_name, ${p.first_name}] end as names
    from match m ${other} join facility f on f.id = m.facility_id where ${id} in (m.a_id, m.b_id) order by m.starts_at desc, m.id limit ${LATELY}`;
  const offers = await sql<{ id: string; with: Who; starts_at: Date; state: string; decline_reason: string | null }[]>`
    select o.id, ${them} as with, o.starts_at, o.state, o.decline_reason from offer o join player t on t.id = o.candidate_id where o.seeker_id = ${id} order by o.created_at desc, o.id limit ${LATELY}`;
  const reports = await sql<{ id: string; reporter: string; accused: string; category: string; created_at: Date; state: string; outcome: string | null }[]>`
    select r.id, a.first_name as reporter, b.first_name as accused, r.category, r.created_at, r.state, r.outcome from report r join player a on a.id = r.reporter_id join player b on b.id = r.accused_id
    where ${id} in (r.reporter_id, r.accused_id) order by r.created_at desc, r.id limit ${LATELY}`;
  return {
    id, firstName: p.first_name, joined: at(p.created_at), home: p.home, maxTravelMinutes: p.max_travel_minutes, hasPhone: p.has_phone, paused: p.paused_at && at(p.paused_at), left: p.deleted_at !== null,
    times: times.map((w) => `${w.date ? w.date.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : `${DAY_NAMES[w.weekday!]}s`}, ${clock(w.from)} to ${clock(w.to % 1440)}`),
    level: { band: BANDS[p.band].label, now: Math.round(p.mu * 10) / 10, giveOrTake: Math.round(p.phi * 10) / 10, matchesCounted: p.matches_counted },
    commitment: { standing: record.standing === "paused" ? "Paused" : standingLabel(record), kept: record.own.kept, counted: record.own.counted, noShows: record.own.noShows,
      misses: misses.map((c) => ({ matchId: c.match_id, what: c.notice === null ? MISSES[c.outcome]! : `${MISSES[c.outcome]}, ${Math.round(c.notice)} hours before`, when: at(c.at), with: c.with })) },
    matches: matches.map((m) => ({ id: m.id, with: m.with, when: at(m.starts_at), court: m.court, state: plain(m.resolution ? `${m.state}, ${m.resolution}` : m.state), score: m.result && scoreSaid(m.result, m.names) })),
    offers: offers.map((o) => ({ id: o.id, with: o.with, when: at(o.starts_at), state: plain(o.state), whyNot: o.decline_reason && plain(o.decline_reason) })),
    reports: reports.map((r) => ({ id: r.id, title: `${r.reporter} reported ${r.accused}: ${REPORT_WORDS[r.category]}`, when: at(r.created_at), state: plain(r.state), outcome: r.outcome && plain(r.outcome) })),
    timeline: await timeline(ctx, id, before),
  };
}

/** What they did, what they were told and what broke for them, newest first. */
async function timeline(ctx: OperatorCtx, id: string, before: Date | null): Promise<PlayerPage["timeline"]> {
  type Row = { at: Date; kind: Moment["kind"]; what: string; req_id: string; match_id: string | null; props: Record<string, string> };
  // Everything one request did has the same moment, so a page never ends halfway through one.
  const rows = await ctx.sql<Row[]>`select at, kind, what, req_id, match_id, props from player_timeline where player_id = ${id} and at < ${before ?? new Date(ctx.now.getTime() + 1)} order by at desc fetch first ${PAGE} rows with ties`;
  const words = (r: Row) => {
    const [, template, channel, state] = /^(\w+) \((\w+), (\w+)\)$/.exec(r.what) ?? [];
    return r.kind === "message" && template ? `"${render(template as Template, r.props).title}" by ${channelWords(channel!)}, ${state}` : r.kind === "problem" ? r.what : plain(r.what);
  };
  return { moments: rows.map((r) => ({ at: r.at.toISOString(), when: when(r.at, ctx.now, ctx.market.timezone), kind: r.kind, what: words(r), reqId: r.req_id, matchId: r.match_id, more: r.props })),
    next: rows.length >= PAGE ? rows.at(-1)!.at.toISOString() : null };
}

/** Separate from the page, and a change, so that every time someone's number was looked at is on record. */
export async function contact(ctx: OperatorCtx, { id }: { id: string }): Promise<{ phone: string | null; email: string | null }> {
  const [p] = await ctx.sql<{ phone: string | null; email: string | null }[]>`select phone, email from player where id = ${id} and market_id = ${ctx.marketId} and deleted_at is null`;
  return p ?? refuse("not_found");
}

const FOUND = 30;
export async function find(ctx: OperatorCtx, { name }: { name: string }): Promise<{ people: Array<Who & { band: string; home: string; paused: boolean }> }> {
  const rows = await ctx.sql<{ id: string; first_name: string; band: Band; home: string; paused: boolean }[]>`select p.id, p.first_name, p.band, f.name as home, p.paused_at is not null as paused
    from player p join facility f on f.id = p.home_facility_id where p.market_id = ${ctx.marketId} and p.deleted_at is null and starts_with(lower(p.first_name), lower(${name})) order by lower(p.first_name), p.id limit ${FOUND}`;
  return { people: rows.map((p) => ({ id: p.id, firstName: p.first_name, band: BANDS[p.band].label, home: p.home, paused: p.paused })) };
}

export async function marketPage(ctx: OperatorCtx) {
  const { id, name, auto_offers: autoOffers, review_one_in: reviewOneIn } = ctx.market;
  const mine = await ctx.sql<{ id: string; name: string }[]>`select m.id, m.name from operator o join market m on m.id = o.market_id where o.auth_subject = ${ctx.operator} order by m.name, m.id`;
  const courts = await ctx.sql<{ id: string; name: string; meetAt: string; hasLights: boolean; surface: string; limitMinutes: number | null; active: boolean }[]>`
    select id, name, meet_at as "meetAt", has_lights as "hasLights", surface, limit_minutes as "limitMinutes", active from facility where market_id = ${id} order by name, id`;
  const running = await ctx.sql<{ key: string; arms: string[] }[]>`select key, arms from experiment where starts_at <= ${ctx.now} and (ends_at is null or ends_at > ${ctx.now})`;
  return { id, name, autoOffers, reviewOneIn, courts, markets: mine, experiments: running.map((e) => ({ key: e.key, arm: armOf(id, e) })) };
}
