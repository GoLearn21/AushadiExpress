/** Everything a pass needs from the database, and what it writes back: Offers, and what each person waiting may read. */
import { DAYS, EMPTY, TOTAL_SLOTS, dayOf, minuteOf, union, window, type Mask } from "@rally/domain/availability";
import type { Commitment } from "@rally/domain/commitment";
import { daylight } from "@rally/domain/daylight";
import { maskOf } from "@rally/domain/free";
import type { Court } from "@rally/domain/match";
import { driveMinutes, partOf, run, type Person } from "@rally/domain/matcher";
import { sayLevel, upper } from "@rally/domain/voice/speech";
import { instantToSlot, isoDay, localNow, slotToInstant } from "@rally/domain/zone";
import { createHash } from "node:crypto";
import { ulid } from "ulid";
import type { Ctx, Market } from "../capability.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { notify } from "../notify.js";
import { whenWords } from "../words.js";
import { DAY_NAMES, freeOf, from } from "./availability.js";
import { commitmentOf } from "./commitment.js";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Between one match and the next. */
export const BETWEEN = HOUR;
export const PASS_AT = 7 * 60 + 30;

// Places ------------------------------------------------------------------------------------------
export type Place = Court & { lat: number; lon: number; playable: Mask };
/** Half hours when a court without lights is in daylight. Different every day, so it is a mask and not two times. */
export async function placesIn(ctx: Ctx, market: Market): Promise<Place[]> {
  const { today } = localNow(ctx.now, market.timezone);
  const rows = await ctx.sql<{ id: string; name: string; has_lights: boolean; lat: number; lon: number }[]>`
    select id, name, has_lights, lat, lon from facility where market_id = ${market.id} and active order by id`;
  return rows.map((f) => ({ id: f.id, name: f.name, hasLights: f.has_lights, lat: f.lat, lon: f.lon,
    playable: union(Array.from({ length: DAYS }, (_, d) => {
      const { lightAtMinute, darkAtMinute } = f.has_lights ? { lightAtMinute: 0, darkAtMinute: 1440 } : daylight(f.lat, f.lon, today + d, market.timezone);
      return window(d, lightAtMinute, darkAtMinute);
    })) }));
}
/** Nobody is offered a July afternoon in the South (story 36). They can still ask for one themselves. */
const HOT_SOUTH_OF = 35, HOT_MONTHS = ["06", "07", "08", "09"];
const tooHot = (f: Place, today: number): Mask => f.lat >= HOT_SOUTH_OF ? EMPTY
  : union(Array.from({ length: DAYS }, (_, d) => (HOT_MONTHS.includes(isoDay(today + d).slice(5, 7)) ? window(d, 12 * 60, 17 * 60) : EMPTY)));

// People ------------------------------------------------------------------------------------------
type SearchWindows = Array<{ date: string; from: number; to: number }>;
export type Someone = { id: string; first_name: string; mu: number; phi: number; matches_counted: number; home_facility_id: string; max_travel_minutes: number; synthetic: boolean; asked: SearchWindows | null };
export const someone = (ctx: Ctx) => ctx.sql`p.id, p.first_name, p.mu, p.phi, p.matches_counted, p.home_facility_id, p.max_travel_minutes, p.synthetic,
  (select s.windows from search s where s.player_id = p.id and s.expires_at > ${ctx.now}) as asked`;
/** Says when they're free, one way or the other. */
export const hasTimes = (ctx: Ctx) => ctx.sql`(exists (select from availability a where a.player_id = p.id) or exists (select from search s where s.player_id = p.id and s.expires_at > ${ctx.now}))`;

export type Ready = Someone & { commitment: Commitment; free: Mask; preferred: Mask; /** What they asked us to look for, if they named a time. */ wanted: Mask | null;
  /** Spoken for: matches and their own open asks. `asked` adds asks they haven't answered. */
  busy: { own: Mask; any: Mask } };
export async function ready(ctx: Ctx, market: Market, people: Someone[]): Promise<Ready[]> {
  const ids = people.map((p) => p.id), tz = market.timezone, { today } = localNow(ctx.now, tz), left = from(ctx.now, today, tz);
  const free = await freeOf(ctx, ids, tz), records = await commitmentOf(ctx, ids), own = new Map<string, Mask>(), any = new Map<string, Mask>();
  const matches = await ctx.sql<{ a_id: string; b_id: string; starts_at: Date; minutes: number; open: boolean }[]>`
    select a_id, b_id, starts_at, minutes, state = 'asked' as open from match
    where market_id = ${market.id} and starts_at > ${new Date(ctx.now.getTime() - 6 * HOUR)} and (state = 'scheduled' or (state = 'asked' and answer_by > ${ctx.now})) and (a_id = any(${ids}) or b_id = any(${ids}))`;
  for (const m of matches) {
    const start = m.starts_at.getTime(), taken = between(instantToSlot(new Date(start - BETWEEN), today, tz), instantToSlot(new Date(start + m.minutes * MINUTE + BETWEEN - 1), today, tz) + 1);
    const mark = (map: Map<string, Mask>, id: string) => map.set(id, (map.get(id) ?? EMPTY) | taken);
    mark(own, m.a_id); mark(any, m.a_id); mark(any, m.b_id);
    if (!m.open) mark(own, m.b_id);
  }
  return people.map((p) => {
    const wanted = p.asked && maskOf(p.asked, today) & left, f = free.get(p.id) ?? { free: EMPTY, preferred: EMPTY };
    return { ...p, commitment: records.get(p.id)!, wanted, free: f.free | (wanted ?? EMPTY), preferred: f.preferred | (wanted ?? EMPTY),
      busy: { own: own.get(p.id) ?? EMPTY, any: any.get(p.id) ?? EMPTY } };
  });
}
function between(first: number, end: number): Mask {
  const lo = Math.max(0, first), hi = Math.min(TOTAL_SLOTS, end);
  return hi <= lo ? EMPTY : ((1n << BigInt(hi - lo)) - 1n) << BigInt(lo);
}
export const personOf = (p: Ready, taken: Mask) => ({ id: p.id, firstName: p.first_name, rating: { mu: p.mu, phi: p.phi, matchesCounted: p.matches_counted }, courtId: p.home_facility_id,
  commitment: p.commitment, free: p.free & ~taken, preferred: p.preferred & ~taken });

// A pass ------------------------------------------------------------------------------------------
/** Could be sent an Offer now: none waiting, nothing on this week or being asked, and they haven't said "not this week" since they last asked us to look. */
const open = (ctx: Ctx) => ctx.sql`
  not exists (select from offer o where o.seeker_id = p.id and (o.state in ('queued', 'live') or (o.state = 'declined' and o.decline_reason = 'not_this_week' and o.decided_at > ${new Date(ctx.now.getTime() - 7 * DAY)}
    and not exists (select from search s where s.player_id = p.id and s.created_at > o.decided_at))))
  and not exists (select from match m where m.starts_at between ${ctx.now} and ${new Date(ctx.now.getTime() + 7 * DAY)}
    and ((m.state = 'scheduled' and p.id in (m.a_id, m.b_id)) or (m.state = 'asked' and m.a_id = p.id and m.answer_by > ${ctx.now})))`;
const active = (ctx: Ctx, market: Market) => ctx.sql`p.market_id = ${market.id} and p.deleted_at is null and p.paused_at is null and ${hasTimes(ctx)}`;

/** Neither person in Offer `o` has become busy, paused, or someone the other must not meet. Why not is never said. */
export const stillGood = (ctx: Ctx) => ctx.sql`
  not exists (select from player p where p.id in (o.seeker_id, o.candidate_id) and (p.deleted_at is not null or p.paused_at is not null))
  and not exists (select from block where (blocker_id, blocked_id) in ((o.seeker_id, o.candidate_id), (o.candidate_id, o.seeker_id)))
  and exists (select from facility f where f.id = o.facility_id and f.active)
  and not exists (select from match m where m.starts_at < o.starts_at + make_interval(mins => o.minutes, secs => ${BETWEEN / 1000}) and m.starts_at + make_interval(mins => m.minutes) > o.starts_at - make_interval(secs => ${BETWEEN / 1000})
    and ((m.state = 'scheduled' and (o.seeker_id in (m.a_id, m.b_id) or o.candidate_id in (m.a_id, m.b_id)))
      or (m.state = 'asked' and m.answer_by > ${ctx.now} and (m.a_id = o.seeker_id or o.candidate_id in (m.a_id, m.b_id)))))`;

/** Or two passes could offer the same person to everyone, or one person two Offers. */
export const oneAtATime = (ctx: Ctx, market: Market) => ctx.sql`select pg_advisory_xact_lock(hashtext(${`matcher:${market.id}`}))`;

/** Looks at the whole Market and makes at most one Offer each, for everyone waiting or only for `seekers`. */
export async function pass(ctx: Ctx, market: Market, cause: "schedule" | "operator", seekers?: string[]): Promise<{ id: string; offers: number }> {
  const { sql, now, policy } = ctx, tz = market.timezone, { today, minute } = localNow(now, tz), began = performance.now(), id = ulid();
  await oneAtATime(ctx, market);
  await sql`insert into matcher_pass ${sql({ id, market_id: market.id, as_of: now, cause, policy_version: policy.version })}`;

  const rows = await sql<Array<Someone & { open: boolean; in_play: number }>>`select ${someone(ctx)}, ${open(ctx)} as open,
    coalesce(i.n, 0) as in_play from player p left join (
      select candidate_id, count(*)::int as n from offer where market_id = ${market.id} and state in ('queued', 'live') group by 1) i on i.candidate_id = p.id where ${active(ctx, market)}`;
  const places = await placesIn(ctx, market), homes = await sql<{ id: string; lat: number; lon: number }[]>`select id, lat, lon from facility where market_id = ${market.id}`, days = (n: number) => new Date(now.getTime() - n * DAY);
  const never = await sql<{ a: string; b: string }[]>`
    select blocker_id as a, blocked_id as b from block join player p on p.id = blocker_id where p.market_id = ${market.id}
    union select seeker_id, candidate_id from offer where market_id = ${market.id} and ((state = 'declined' and decided_at > ${days(60)}) or state in ('queued', 'live') or (state in ('lapsed', 'rejected') and created_at > ${days(14)}))
    union select a_id, b_id from match where market_id = ${market.id} and (created_at > ${days(14)} or (state = 'declined' and closed_at > ${days(60)}))`;
  const together = await sql<{ a: string; b: string; n: number }[]>`
    select least(a_id, b_id) as a, greatest(a_id, b_id) as b, count(*)::int as n from match where market_id = ${market.id} and state = 'confirmed' and starts_at > ${days(90)} group by 1, 2`;

  const notice = from(new Date(now.getTime() + policy.noticeHours * HOUR), today, tz);
  // Time for one person to say yes, then the other, and for both to get ready.
  const soonest = from(new Date(now.getTime() + 3 * policy.answerLeadHours * HOUR), today, tz);
  const people = (await ready(ctx, market, rows)).map((p, i): Person => {
    const { open, in_play } = rows[i]!, wanted = p.wanted && p.wanted & soonest;
    return { ...personOf(p, p.busy.any), maxTravelMinutes: p.max_travel_minutes, synthetic: p.synthetic, inPlay: in_play,
      seeking: !open || (seekers && !seekers.includes(p.id)) ? null
        : { free: ((p.free & notice) | (wanted ?? EMPTY)) & ~p.busy.own, preferred: (wanted ?? p.preferred & notice) & ~p.busy.own } };
  });
  const found = run({ today, nowMinute: minute, slotsNeeded: Math.ceil(policy.matchMinutes / 30), people,
    courts: places.map((f) => ({ ...f, playable: f.playable & ~tooHot(f, today) })),
    // From every home court, open or not: one that has closed is still where someone sets out from.
    minutes: Object.fromEntries(homes.map((a) => [a.id, Object.fromEntries(places.map((b) => [b.id, driveMinutes(a, b)]))])),
    never: never.map((x) => [x.a, x.b]), together: together.map((x) => [x.a, x.b, x.n]) });

  // Everyone about to be written about, in id order like everybody else's locks, or two people answering each other could be stopped by this.
  await sql`select 1 from player where id = any(${[...found.offers.flatMap((o) => [o.seekerId, o.candidateId]), ...found.holds.map((h) => h.playerId)]}) order by id for key share`;
  // Turning an Offer down is free, so how many one person sees in a week is not (story 113).
  const { capacity, perHour } = policy.budgets.offers;
  const paid = new Set((await sql<{ id: string }[]>`select id from unnest(${found.offers.map((o) => o.seekerId)}::text[]) as id where take_token(id, 'offers', ${capacity}, ${perHour}, ${now})`).map((r) => r.id));
  const offers = found.offers.filter((o) => paid.has(o.seekerId)).map((o) => {
    const offerId = ulid(), starts_at = slotToInstant(o.slot, today, tz);
    return { o, row: { id: offerId, pass_id: id, market_id: market.id, seeker_id: o.seekerId, candidate_id: o.candidateId, facility_id: o.courtId, starts_at, minutes: policy.matchMinutes, score: o.score,
      reasons: sql.json(o.reasons), policy_version: policy.version, state: "queued", answer_by: lastAnswer(ctx, starts_at), created_at: now,
      sampled: market.auto_offers && createHash("sha256").update(offerId).digest().readUInt32BE(0) % market.review_one_in === 0 } };
  });
  if (offers.length) await sql`insert into offer ${sql(offers.map((x) => x.row))}`;
  if (found.holds.length) await sql`
    insert into hold (player_id, pass_id, pool, near_fits, at)
    select h.id, ${id}, h.pool, h.near, ${now} from jsonb_to_recordset(${sql.json(found.holds.map((h) => ({ id: h.playerId, pool: h.pool, near: h.nearFits.map((n): NearFit => ({
      level: upper(sayLevel(n.gap)), when: `${DAY_NAMES[(today + dayOf(n.slot) + 4) % 7]} ${partOf(minuteOf(n.slot))}`, minutes: n.minutes })) })))}) as h (id text, pool int, near jsonb)
    on conflict (player_id) do update set pass_id = excluded.pass_id, pool = excluded.pool, near_fits = excluded.near_fits, at = excluded.at`;
  for (const { o, row } of offers) await emit(ctx, "offer_made", { pass_id: id, score: o.score, fit: o.fit, arm: null, sampled: row.sampled, state: market.auto_offers ? "live" : "queued" }, { playerId: o.seekerId, offerId: row.id });
  if (market.auto_offers) await goLive(ctx, market, offers.map((x) => x.row.id));

  const ms = Math.round(performance.now() - began);
  await sql`update matcher_pass set phase = 'done', players = ${people.length}, pairs = ${found.pairs}, offers = ${offers.length}, ms = ${ms} where id = ${id}`;
  await emit(ctx, "pass_finished", { pass_id: id, players: people.length, pairs: found.pairs, offers: offers.length, ms }, { playerId: null });
  return { id, offers: offers.length };
}
export type NearFit = { level: string; when: string; minutes: number };

/** After this, there is no time left for the other person to answer. */
const lastAnswer = (ctx: Ctx, start: Date) => new Date(start.getTime() - 2 * ctx.policy.answerLeadHours * HOUR);

/** Puts queued Offers that can still happen in front of people and tells them, one Offer each. Returns the ones that went. The caller holds `oneAtATime`. */
export async function goLive(ctx: Ctx, market: Market, ids: string[]): Promise<Array<{ id: string; seeker_id: string }>> {
  const { sql, now, policy } = ctx;
  const rows = await sql<{ id: string; seeker_id: string; starts_at: Date; first_name: string }[]>`
    update offer o set state = 'live', answer_by = date_bin('30 minutes', least(o.answer_by, ${new Date(now.getTime() + policy.offerHours * HOUR)}), 'epoch')
    from player c where c.id = o.candidate_id and o.state = 'queued' and o.market_id = ${market.id} and ${stillGood(ctx)}
      and o.id in (select distinct on (seeker_id) q.id from offer q where q.id = any(${ids}) and q.state = 'queued' and q.answer_by > ${new Date(now.getTime() + HOUR)}
        and not exists (select from offer l where l.seeker_id = q.seeker_id and l.state = 'live') order by q.seeker_id, q.score desc, q.id)
    returning o.id, o.seeker_id, o.starts_at, c.first_name`;
  for (const o of rows) await notify(ctx, { to: o.seeker_id, template: "offer_ready", params: { name: o.first_name, when: whenWords(o.starts_at, now, market.timezone) }, link: "/offer", once: `offer:${o.id}` });
  return rows;
}

export const matcherJobs: Job[] = [
  { name: "matcher_pass", every: { atLocalMinute: PASS_AT },
    async run(ctx, market) {
      const { offers } = await pass(ctx, market, "schedule");
      await ctx.sql`delete from search s using player p where p.id = s.player_id and p.market_id = ${market.id} and s.expires_at <= ${ctx.now}`;
      return offers;
    } },
  // Someone who has just asked us to look, or just lost a match, is looked at within a minute.
  { name: "search_pass", every: "minute",
    async run(ctx, market) {
      const waiting = await ctx.sql<{ id: string }[]>`select p.id from search s join player p on p.id = s.player_id where s.expires_at > ${ctx.now} and ${active(ctx, market)} and ${open(ctx)}
        and not exists (select from hold h where h.player_id = p.id and h.at > s.created_at)`;
      return waiting.length ? (await pass(ctx, market, "schedule", waiting.map((w) => w.id))).offers : 0;
    } },
];
