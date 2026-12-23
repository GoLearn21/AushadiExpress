/** Who could play whom: the pool a search ranks, Offers and The Hold. The passes that make them are in matcher.ts. */
import { DAYS } from "@rally/domain/availability";
import { daylight } from "@rally/domain/daylight";
import type { Court, Player, Seeker } from "@rally/domain/match";
import { driveMinutes, type Reason } from "@rally/domain/matcher";
import { sayLevel, standingLabel, upper } from "@rally/domain/voice/speech";
import type { Opponent, When } from "@rally/domain/wire";
import { dayFromIso, localNow, toInstant } from "@rally/domain/zone";
import type { TransactionSql } from "postgres";
import { ulid } from "ulid";
import type { Ctx, Market, OperatorCtx, PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { notify } from "../notify.js";
import { refuse } from "../refusal.js";
import { whenWords } from "../words.js";
import { DAY_NAMES, people, type People } from "./availability.js";
import { commitmentOf } from "./commitment.js";
import { ask } from "./matches.js";
import { PASS_AT, goLive, hasTimes, matcherJobs, oneAtATime, pass, personOf, placesIn, ready, someone, stillGood, type NearFit, type Someone } from "./matcher.js";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const MOST = 500;

/** Everything `rank` needs for one Player. Blocked and paused people are never in it. */
export type Pool = { seeker: Seeker; players: Player[]; courts: Court[]; lightAtMinute: number; darkAtMinute: number };
export async function poolFor(ctx: Ctx, playerId: string, market: Market): Promise<Pool> {
  const { sql, now } = ctx, places = await placesIn(ctx, market);
  const [me] = await sql<Someone[]>`select ${someone(ctx)} from player p where p.id = ${playerId}`;
  // Their own home court may have closed since; the drive still starts there.
  const [home] = await sql<{ lat: number; lon: number }[]>`select lat, lon from facility where id = ${me!.home_facility_id}`;
  const drive = new Map(places.map((f) => [f.id, driveMinutes(home!, f)])), near = places.filter((f) => drive.get(f.id)! <= me!.max_travel_minutes);
  // Everyone in here is an adult: nobody joins without saying so (story 109).
  const others = await sql<Someone[]>`select ${someone(ctx)} from player p
    where p.market_id = ${market.id} and p.id <> ${playerId} and p.deleted_at is null and p.paused_at is null and p.synthetic = ${me!.synthetic}
      and abs(p.mu - ${me!.mu}::float8) <= 2 and p.home_facility_id = any(${near.map((f) => f.id)}) and ${hasTimes(ctx)}
      and not exists (select from block where (blocker_id, blocked_id) in ((p.id, ${playerId}), (${playerId}, p.id)))
    order by abs(p.mu - ${me!.mu}::float8), p.id limit ${MOST}`;
  const played = new Map((await sql<{ id: string; n: number }[]>`
    select case when a_id = ${playerId} then b_id else a_id end as id, count(*)::int as n from match
    where ${playerId} in (a_id, b_id) and state = 'confirmed' and starts_at > ${new Date(now.getTime() - 90 * DAY)} group by 1`).map((r) => [r.id, r.n]));

  const [mine, ...theirs] = await ready(ctx, market, [me!, ...others]);
  const seeker = personOf(mine!, mine!.busy.own), place = new Map(places.map((f) => [f.id, f]));
  // The masks already keep each unlit court to its own daylight, day by day; one pair of times for three weeks can only be the widest.
  const { today } = localNow(now, market.timezone), unlit = places.filter((f) => !f.hasLights);
  const light = unlit.flatMap((f) => Array.from({ length: DAYS }, (_, d) => daylight(f.lat, f.lon, today + d, market.timezone)));
  return {
    seeker: { rating: seeker.rating, free: seeker.free, preferred: seeker.preferred },
    players: theirs.map((p): Player => {
      const court = place.get(p.home_facility_id)!;
      return { ...personOf(p, p.busy.own | ~court.playable), travelMinutes: drive.get(court.id)!, matchesTogetherLast90Days: played.get(p.id) ?? 0 };
    }),
    courts: places.map(({ id, name, hasLights }) => ({ id, name, hasLights })),
    lightAtMinute: Math.min(720, ...light.map((l) => l.lightAtMinute)), darkAtMinute: Math.max(720, ...light.map((l) => l.darkAtMinute)),
  };
}

// Looking ------------------------------------------------------------------------------------------
/** "Tell me when someone fits": remembered as real dates, or null for any time they're free. */
export async function keepLooking(ctx: PlayerCtx, windows: Array<{ date: string; from: number; to: number }> | null): Promise<void> {
  // A time already gone, or that never was ("in five hours", at eight in the evening), leaves any time.
  const ends = (w: { date: string; to: number }) => toInstant(dayFromIso(w.date), w.to, ctx.market.timezone).getTime(), ahead = (windows ?? []).filter((w) => ends(w) > ctx.now.getTime());
  const row = { player_id: ctx.playerId, windows: ahead.length ? ctx.sql.json(ahead) : null, created_at: ctx.now, expires_at: new Date(ahead.length ? Math.max(...ahead.map(ends)) : ctx.now.getTime() + DAYS * DAY) };
  await ctx.sql`insert into search ${ctx.sql(row)} on conflict (player_id) do update set windows = excluded.windows, created_at = excluded.created_at, expires_at = excluded.expires_at`;
  await emit(ctx, "search_started", { windows: ahead.length || null });
}
/** The Matcher should look again soon for someone who has just lost a match through no fault of theirs. */
export async function lookAgain(ctx: Ctx, playerId: string): Promise<void> {
  const until = new Date(ctx.now.getTime() + DAYS * DAY);
  // What they asked for still stands, unless its day has gone.
  await ctx.sql`insert into search ${ctx.sql({ player_id: playerId, windows: null, created_at: ctx.now, expires_at: until })}
    on conflict (player_id) do update set created_at = excluded.created_at, windows = case when search.expires_at > ${ctx.now} then search.windows end, expires_at = case when search.expires_at > ${ctx.now} then search.expires_at else excluded.expires_at end`;
}

// An Offer ----------------------------------------------------------------------------------------
type Row = { id: string; seeker_id: string; candidate_id: string; facility_id: string; starts_at: Date; minutes: number; state: string; answer_by: Date; reasons: Reason[] };
/** The one in front of them; or the last one, if it ran out within a day, which they may still want (story 29). */
const showing = (ctx: Ctx) => ctx.sql`((o.state = 'live' and o.answer_by > ${ctx.now}) or (o.state in ('live', 'lapsed') and o.answer_by > ${new Date(ctx.now.getTime() - DAY)}
  and not exists (select from offer later where later.seeker_id = o.seeker_id and later.created_at > o.created_at and later.state not in ('queued', 'rejected'))))`;

export type LiveOffer = { id: string; candidateId: string; facilityId: string; startsAt: Date; answerBy: Date };
export async function liveOffer(ctx: PlayerCtx): Promise<LiveOffer | null> {
  const [o] = await ctx.sql<Row[]>`select o.* from offer o where o.seeker_id = ${ctx.playerId} and o.state = 'live' and o.answer_by > ${ctx.now} and ${stillGood(ctx)}`;
  return o ? { id: o.id, candidateId: o.candidate_id, facilityId: o.facility_id, startsAt: o.starts_at, answerBy: o.answer_by } : null;
}

/** At most four, and none has to be picked. */
export const DECLINE_REASONS = { bad_time: "That time doesn't work", too_far: "Too far", wrong_level: "Not the right level", not_this_week: "Not this week" } as const;
export type DeclineReason = keyof typeof DECLINE_REASONS;
const say = (r: Reason): string => {
  switch (r.template) {
    case "both_free": return `You're both free ${DAY_NAMES[r.params.weekday]} ${r.params.part}`;
    case "around_level": return "Right around your level";
    case "easier_start": return "A slightly easier start";
    case "reliable": return "Turns up when they say they will";
    case "minutes_apart": return `About ${r.params.minutes} minutes apart`;
    case "played": return `Played ${r.params.matches} ${r.params.matches === 1 ? "match" : "matches"} on Rally`;
  }
};

export type OfferView = {
  id: string;
  /** It ran out while they were deciding: "Still interested?" */
  again: boolean; say: string | null;
  person: Omit<Opponent, "id">; when: When; minutes: number; court: { name: string; meetAt: string }; minutesAway: number;
  reasons: string[]; until: string | null; declineReasons: Array<{ id: DeclineReason; label: string }>;
};
export async function nextOffer(ctx: PlayerCtx): Promise<{ offer: OfferView | null; waiting: number }> {
  const { sql, me, now, market } = ctx;
  const [o] = await sql<Array<Row & { waiting: number; first_name: string; mu: number; photo: boolean; court: string; meet_at: string; lat: number; lon: number; home_lat: number; home_lon: number }>>`
    select o.*, p.first_name, p.mu, exists (select from player_photo where player_id = p.id) as photo, f.name as court, f.meet_at, f.lat, f.lon, h.lat as home_lat, h.lon as home_lon
    from offer o join player p on p.id = o.candidate_id join facility f on f.id = o.facility_id join facility h on h.id = ${me.home_facility_id}
    where o.seeker_id = ${me.id} and ${showing(ctx)} and o.starts_at > ${new Date(now.getTime() + 2 * HOUR)} and ${stillGood(ctx)} order by o.answer_by desc limit 1`;
  const [{ waiting }] = await sql<[{ waiting: number }]>`select count(*)::int as waiting from offer where seeker_id = ${me.id} and state = 'queued'`;
  if (!o) return { offer: null, waiting: 0 };
  const them = (await commitmentOf(ctx, [o.candidate_id])).get(o.candidate_id)!, again = o.answer_by <= now, words = (at: Date) => whenWords(at, now, market.timezone);
  return { waiting, offer: {
    id: o.id, again, say: again ? `Still interested? We'll ask ${o.first_name}.` : null,
    person: { firstName: o.first_name, standing: standingLabel(them), reliable: them.standing === "reliable", level: upper(sayLevel(o.mu - me.mu)), photo: o.photo && !again ? `/v1/photos/${o.candidate_id}` : null },
    when: { startsAt: o.starts_at.toISOString(), words: words(o.starts_at) }, minutes: o.minutes, court: { name: o.court, meetAt: o.meet_at },
    minutesAway: driveMinutes({ lat: o.home_lat, lon: o.home_lon }, o), reasons: o.reasons.map(say), until: again ? null : `until ${words(o.answer_by)}`,
    declineReasons: Object.entries(DECLINE_REASONS).map(([id, label]) => ({ id: id as DeclineReason, label })),
  } };
}

async function mine(ctx: PlayerCtx, id: string): Promise<{ candidate_id: string; facility_id: string; starts_at: Date }> {
  const [o] = await ctx.sql<Row[]>`select * from offer where id = ${id} and seeker_id = ${ctx.playerId} and state not in ('queued', 'rejected')`;
  return o ?? refuse("not_found");
}
/** Yes to an Offer is an ask to the other person. Of two people saying yes to the same one, the first gets them. */
export async function acceptOffer(ctx: PlayerCtx, { id, kind }: { id: string; kind: "match" | "hit" }): Promise<{ matchId: string }> {
  const { candidate_id: them, facility_id, starts_at } = await mine(ctx, id);
  await ctx.sql`select 1 from player where id in (${ctx.playerId}, ${them}) order by id for update`;
  const [now] = await ctx.sql<{ state: string; ok: boolean }[]>`select o.state, ${showing(ctx)} and ${stillGood(ctx)} as ok from offer o where o.id = ${id} for update`;
  if (now!.state === "accepted" || now!.state === "declined") refuse("already_done");
  if (!now!.ok) refuse(ctx.me.paused_at ? "paused" : "offer_gone");
  // `ask` settles the Offer and ties the match to it.
  return ask(ctx, { playerId: them, startsAt: starts_at, facilityId: facility_id, source: "offer", kind });
}
export async function declineOffer(ctx: PlayerCtx, { id, reason }: { id: string; reason: DeclineReason | null }): Promise<void> {
  const { candidate_id } = await mine(ctx, id);
  await ctx.sql`select 1 from player where id = ${ctx.playerId} for update`;
  // A screen left open on one that has gone must not answer a newer one about the same person.
  const [open] = await ctx.sql`select 1 from offer o where o.id = ${id} and ${showing(ctx)}`;
  if (!open || !(await settleOffer(ctx, ctx.playerId, candidate_id, "declined", reason ?? undefined))) refuse("already_done");
}
/** Marks a live Offer to this Player about this candidate as answered. Does nothing if there is none. */
export async function settleOffer(ctx: Ctx, seekerId: string, candidateId: string, how: "accepted" | "declined", reason?: string): Promise<string | null> {
  // People before Offers, everywhere, so a yes on one phone and a no on another can't wait on each other.
  await ctx.sql`select 1 from player where id = ${seekerId} for update`;
  const [o] = await ctx.sql<{ id: string; score: number; arm: string | null }[]>`
    update offer o set state = ${how}, decided_at = ${ctx.now}, decline_reason = ${reason ?? null} where o.seeker_id = ${seekerId} and o.candidate_id = ${candidateId} and ${showing(ctx)} returning id, score, arm`;
  if (how === "accepted") await ctx.sql`delete from search where player_id = ${seekerId}`;
  if (!o) return null;
  const about = { playerId: seekerId, offerId: o.id };
  if (how === "accepted") await emit(ctx, "offer_accepted", { score: o.score, arm: o.arm }, about);
  else {
    await emit(ctx, "offer_declined", { reason: reason ?? null, score: o.score, arm: o.arm }, about);
    // Saying no costs nothing: the next one is looked for straight away, unless they've had enough for now.
    if (reason !== ("not_this_week" satisfies DeclineReason)) await lookAgain(ctx, seekerId);
  }
  return o.id;
}
/** They've read who it is. Once per Offer. */
export async function offerSeen(ctx: PlayerCtx, { id }: { id: string }): Promise<void> {
  await mine(ctx, id);
  await ctx.sql`select 1 from player where id = ${ctx.playerId} for update`;
  const [seen] = await ctx.sql`select 1 from domain_event where player_id = ${ctx.playerId} and type = 'reveal_reached' and offer_id = ${id}`;
  if (!seen) await emit(ctx, "reveal_reached", {}, { offerId: id });
}

// The Hold ----------------------------------------------------------------------------------------
export type HoldView = { looked: When | null; next: When; people: People | null; /** Nobody to show yet: the screen asks them to bring someone. */ invite: boolean; nearFits: NearFit[] };
/** Reads the one row the last pass wrote for them. Works nothing out. */
export async function hold(ctx: PlayerCtx): Promise<HoldView> {
  const { now, market: { timezone: tz } } = ctx, { today, minute } = localNow(now, tz), when = (at: Date): When => ({ startsAt: at.toISOString(), words: whenWords(at, now, tz) });
  const [h] = await ctx.sql<{ pool: number; near_fits: NearFit[]; at: Date }[]>`select pool, near_fits, at from hold where player_id = ${ctx.playerId}`;
  return { looked: h ? when(h.at) : null, next: when(toInstant(minute < PASS_AT ? today : today + 1, PASS_AT, tz)),
    people: h ? people(h.pool) : null, invite: h !== undefined && h.pool < 12, nearFits: h?.near_fits ?? [] };
}
export async function holdSeen(ctx: PlayerCtx): Promise<void> {
  const [h] = await ctx.sql<{ pool: number }[]>`select pool from hold where player_id = ${ctx.playerId}`;
  await emit(ctx, "hold_seen", { pool: h?.pool ?? null });
}

// The Operator ------------------------------------------------------------------------------------
/** Always answers with a pass to look up, even one that failed and changed nothing. */
export async function runPass(ctx: OperatorCtx): Promise<{ passId: string }> {
  try { return { passId: (await (ctx.sql as TransactionSql).savepoint((sql) => pass({ ...ctx, sql }, ctx.market, "operator"))).id }; }
  catch (e) {
    const id = ulid(), error = e instanceof Error ? e.message : String(e);
    ctx.deps.log({ level: "error", req_id: ctx.reqId, capability: "run_pass", market_id: ctx.marketId, message: error, stack: e instanceof Error ? e.stack : undefined });
    await ctx.sql`insert into matcher_pass ${ctx.sql({ id, market_id: ctx.marketId, as_of: ctx.now, cause: "operator", phase: "failed", policy_version: ctx.policy.version, error })}`;
    return { passId: id };
  }
}
export async function getPass(ctx: OperatorCtx, { id }: { id: string }) {
  const [p] = await ctx.sql`select id, cause, phase, as_of as "asOf", players, pairs, offers, ms, error from matcher_pass where id = ${id} and market_id = ${ctx.marketId}`;
  return p ?? refuse("not_found");
}
/** Sends the ones still worth sending. The rest are let go, and those people looked at again. */
export async function release(ctx: OperatorCtx, { ids }: { ids: string[] }): Promise<{ released: string[] }> {
  await oneAtATime(ctx, ctx.market);
  await letGo(ctx, ctx.market);
  const gone = await goLive(ctx, ctx.market, ids);
  for (const o of gone) await emit(ctx, "offer_released", { by: "operator" }, { playerId: o.seeker_id, offerId: o.id });
  return { released: gone.map((o) => o.id) };
}
export async function reject(ctx: OperatorCtx, { id }: { id: string }): Promise<void> {
  await ctx.sql`select 1 from player where id = (select seeker_id from offer where id = ${id} and market_id = ${ctx.marketId}) for update`;
  const [o] = await ctx.sql<{ seeker_id: string }[]>`update offer set state = 'rejected', decided_at = ${ctx.now} where id = ${id} and market_id = ${ctx.marketId} and state = 'queued' returning seeker_id`;
  if (!o) refuse("already_done");
  await lookAgain(ctx, o.seeker_id);
}

// What time does ----------------------------------------------------------------------------------
/** Offers that can't happen any more, seen or not. Whoever was looking at one is found another at once. */
async function letGo(ctx: Ctx, market: Market): Promise<number> {
  const spoiled = () => ctx.sql`o.market_id = ${market.id} and o.state in ('queued', 'live') and ((o.state = 'queued' and o.answer_by <= ${new Date(ctx.now.getTime() + HOUR)}) or not (${stillGood(ctx)}))`;
  const seekers = (await ctx.sql<{ id: string }[]>`select o.seeker_id as id from offer o where ${spoiled()}`).map((o) => o.id);
  if (!seekers.length) return 0;
  await ctx.sql`select 1 from player where id = any(${seekers}) order by id for update`;
  const gone = await ctx.sql<{ id: string; seeker_id: string; arm: string | null; was: string }[]>`
    update offer o set state = 'superseded', decided_at = ${ctx.now} from offer was
    where was.id = o.id and o.seeker_id = any(${seekers}) and ${spoiled()}
    returning o.id, o.seeker_id, o.arm, was.state as was`;
  for (const o of gone) {
    if (o.was === "live") await emit(ctx, "offer_lost_race", { arm: o.arm }, { playerId: o.seeker_id, offerId: o.id });
    await lookAgain(ctx, o.seeker_id);
  }
  return gone.length;
}
export const offerJobs: Job[] = [
  { name: "offer_deadline", every: "minute",
    async run(ctx, market) {
      const gone = await letGo(ctx, market);
      const lapsed = await ctx.sql<{ id: string; seeker_id: string; arm: string | null }[]>`
        update offer set state = 'lapsed', decided_at = ${ctx.now} where market_id = ${market.id} and state = 'live' and answer_by <= ${ctx.now} returning id, seeker_id, arm`;
      for (const o of lapsed) await emit(ctx, "offer_lapsed", { arm: o.arm }, { playerId: o.seeker_id, offerId: o.id });
      return gone + lapsed.length;
    } },
  // Someone who has waited a day for a first Offer is the Operator's to look after before they notice (story 24).
  { name: "first_offer_sla", every: "minute",
    async run(ctx, market) {
      const since = new Date(ctx.now.getTime() - ctx.policy.firstOfferHours * HOUR);
      const late = await ctx.sql<{ id: string; since: Date }[]>`
        select p.id, a.since from player p join lateral (select min(created_at) as since from availability where player_id = p.id) a on a.since <= ${since}
        where p.market_id = ${market.id} and p.created_at <= ${since} and p.deleted_at is null and p.paused_at is null
          and not exists (select from offer o where o.seeker_id = p.id and o.state in ('live', 'accepted', 'declined', 'lapsed'))
          and not exists (select from match m where p.id in (m.a_id, m.b_id))
          and not exists (select from domain_event e where e.player_id = p.id and e.type = 'first_offer_overdue') order by a.since, p.id`;
      for (const { id, since } of late) {
        await emit(ctx, "first_offer_overdue", { hours: Math.floor((ctx.now.getTime() - since.getTime()) / HOUR) }, { playerId: id });
        await notify(ctx, { to: "operator", template: "op_first_offer_overdue", params: { player: id }, link: `/operator/player/${id}`, once: `first-offer:${id}` });
      }
      return late.length;
    } },
  ...matcherJobs,
];
