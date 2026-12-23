/**
 * What the conversation may know, read once per turn. This never leaves the server: it holds other
 * people's free times and records. The phone gets a `Turn` (domain/voice/view.ts) made from it.
 */
import { EMPTY } from "@rally/domain/availability";
import type { Court, Offer, Player } from "@rally/domain/match";
import type { Facts, Match, Saved } from "@rally/domain/voice/brain";
import { instantToSlot, localNow } from "@rally/domain/zone";
import type { PlayerCtx } from "../capability.js";
import { commitmentOf } from "./commitment.js";
import { liveOffer, poolFor } from "./offers.js";

/** A saved ask keeps its real time; everything else is stored as it was said. */
export type StoredSaved = Exclude<Saved, { what: "ask" }> | { what: "ask"; playerId: string; startsAt: string };

type Row = { id: string; a_id: string; facility_id: string; starts_at: Date; minutes: number; state: string; mine: boolean;
  them: string; first_name: string; mu: number; phi: number; matches_counted: number; home_facility_id: string; blocked: boolean };

export async function factsFor(ctx: PlayerCtx, driving: boolean): Promise<Facts> {
  const { sql, me, market } = ctx, tz = market.timezone, local = localNow(ctx.now, tz);
  const pool = await poolFor(ctx, me.id, market);

  const rows = await sql<Row[]>`
    select m.id, m.a_id, m.facility_id, m.starts_at, m.minutes, m.state, m.a_id = ${me.id} as mine,
      p.id as them, p.first_name, p.mu, p.phi, p.matches_counted, p.home_facility_id,
      exists (select from block b where (b.blocker_id, b.blocked_id) in ((${me.id}, p.id), (p.id, ${me.id}))) as blocked
    from match m join player p on p.id = case when m.a_id = ${me.id} then m.b_id else m.a_id end
    where ${me.id} in (m.a_id, m.b_id) and (
      (m.state = 'asked' and m.answer_by > ${ctx.now})
      or (m.state in ('scheduled', 'awaiting_countersign') and m.starts_at > ${new Date(ctx.now.getTime() - ctx.policy.disputeDays * 86_400_000)}
        and not exists (select from attestation t where t.match_id = m.id and t.side = case when m.a_id = ${me.id} then 0 else 1 end)))
    order by m.starts_at`;
  const matches = rows.map((r): Match => ({
    id: r.id, opponentId: r.them, slot: instantToSlot(r.starts_at, local.today, tz), courtId: r.facility_id,
    state: r.state === "asked" ? (r.mine ? "asked" : "incoming")
      : r.state === "scheduled" && r.starts_at.getTime() + r.minutes * 60_000 > ctx.now.getTime() ? "scheduled" : "awaiting_score",
  }));

  const stored = await sql<{ item: StoredSaved }[]>`select item from saved_item where player_id = ${me.id} order by at, id`;
  const saved = stored.map(({ item }): Saved => (item.what === "ask" ? { what: "ask", playerId: item.playerId, slot: instantToSlot(new Date(item.startsAt), local.today, tz) } : item))
    // Something saved for a day that has gone, or a match that is no longer waiting, is not worth reading out.
    .filter((x) => (x.what === "ask" ? x.slot * 30 > local.minute : x.what === "invite" || matches.some((m) => m.id === x.matchId)));

  // People they have a match with are always known, even if the Matcher would never pair them again.
  const inPool = new Map(pool.players.map((p) => [p.id, p]));
  const strangers = [...new Map(rows.filter((r) => !inPool.has(r.them)).map((r) => [r.them, r])).values()];
  const records = await commitmentOf(ctx, [me.id, ...strangers.map((r) => r.them)]);
  const others = strangers.map((r): Player => ({
    id: r.them, firstName: r.first_name, rating: { mu: r.mu, phi: r.phi, matchesCounted: r.matches_counted }, free: EMPTY, preferred: EMPTY,
    commitment: records.get(r.them)!, travelMinutes: 15, courtId: r.home_facility_id, matchesTogetherLast90Days: 0, blocked: r.blocked,
  }));

  const live = await liveOffer(ctx), candidate = live && inPool.get(live.candidateId), court = live && pool.courts.find((c) => c.id === live.facilityId);
  const suggested: Offer | null = live && candidate && court
    ? { player: candidate, court, slot: instantToSlot(live.startsAt, local.today, tz), score: 0, levelGap: candidate.rating.mu - me.mu } : null;

  const before = await sql<{ id: string }[]>`select distinct case when a_id = ${me.id} then b_id else a_id end as id from match where ${me.id} in (a_id, b_id) and state in ('scheduled', 'awaiting_countersign', 'disputed', 'confirmed', 'cancelled')`;
  const courts = await allCourts(ctx, pool.courts, matches);
  return {
    today: local.today, todayWeekday: local.weekday, nowMinute: local.minute, lightAtMinute: pool.lightAtMinute, darkAtMinute: pool.darkAtMinute,
    maxTravelMinutes: me.max_travel_minutes, slotsNeeded: Math.ceil(ctx.policy.matchMinutes / 30), driving, saved, matches, courts,
    me: { ...pool.seeker, commitment: records.get(me.id)! }, players: [...pool.players, ...others],
    known: [...new Set([...before.map((r) => r.id), ...matches.map((m) => m.opponentId), ...saved.flatMap((x) => (x.what === "ask" ? [x.playerId] : []))])],
    ...(suggested && { suggested }),
  };
}

/** A match can be at a court that has since closed; it still has a name. */
async function allCourts(ctx: PlayerCtx, open: Court[], matches: Match[]): Promise<Court[]> {
  const missing = [...new Set(matches.map((m) => m.courtId))].filter((id) => !open.some((c) => c.id === id));
  if (!missing.length) return open;
  const rows = await ctx.sql<{ id: string; name: string; has_lights: boolean }[]>`select id, name, has_lights from facility where id in ${ctx.sql(missing)}`;
  return [...open, ...rows.map((r) => ({ id: r.id, name: r.name, hasLights: r.has_lights }))];
}
