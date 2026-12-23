/** What the Operator can do. Each answers with who it was about, so the time it took is counted against the right people. */
import type { ScoreReport } from "@rally/domain/canon";
import { ulid } from "ulid";
import type { Ctx, OperatorCtx, PlayerCtx, PlayerRow } from "../../capability.js";
import { emit } from "../../events.js";
import { notify } from "../../notify.js";
import { Refusal, refuse } from "../../refusal.js";
import { commitmentOf } from "../commitment.js";
import type { Correction } from "../feedback.js";
import { accept, ask, endAllBetween, rulingNoShow } from "../matches.js";
import { lookAgain } from "../offers.js";
import { rule } from "../scores.js";

export type Done = { about: string[]; answer?: object };

const MOST_SECONDS = 30 * 60;
/** From opening it to finishing it, shared out between the people it was about. A screen left open all night is not work. */
export async function spent(ctx: OperatorCtx, w: { capability: string; cause: string; openedAt: Date }, about: string[]): Promise<void> {
  const seconds = Math.min(MOST_SECONDS, Math.max(0, Math.round((ctx.now.getTime() - w.openedAt.getTime()) / 1000))), who = about.length ? about : [null];
  await ctx.sql`insert into support_minutes ${ctx.sql(who.map((player_id, i) => ({ id: ulid(), market_id: ctx.marketId, operator_subject: ctx.operator, player_id, cause: w.cause, capability: w.capability,
    seconds: Math.floor((seconds + i) / who.length), at: ctx.now })))}`;
}

/** Taken in id order everywhere. */
const lock = (ctx: Ctx, ids: string[]) => ctx.sql<{ id: string; paused_at: Date | null; deleted_at: Date | null }[]>`select id, paused_at, deleted_at from player where id = any(${ids}) and market_id = ${ctx.marketId} order by id for update`;
async function pairOf(ctx: OperatorCtx, matchId: string): Promise<{ state: string; pair: string[] }> {
  const [m] = await ctx.sql<{ state: string; pair: string[] }[]>`select state, array[a_id, b_id] as pair from match where id = ${matchId} and market_id = ${ctx.marketId}`;
  return m ?? refuse("not_found");
}

// Matches ------------------------------------------------------------------------------------------
/** `score` is from side a, or null when nobody can know. What each of them sent stays as it was. */
export async function ruleDispute(ctx: OperatorCtx, x: { id: string; score: ScoreReport | null }): Promise<Done> {
  const { pair } = await pairOf(ctx, x.id);
  await rule(ctx, { matchId: x.id, score: x.score, by: ctx.operator });
  return { about: pair };
}
export async function ruleNoShow(ctx: OperatorCtx, x: { id: string; playerId: string; counts: boolean }): Promise<Done> {
  await lock(ctx, (await pairOf(ctx, x.id)).pair);
  // They have since agreed a score, or sent one: that says who was there.
  if (!["scheduled", "cancelled"].includes((await pairOf(ctx, x.id)).state)) refuse("already_done");
  await rulingNoShow(ctx, x.id, x.playerId, x.counts);
  return { about: [x.playerId] };
}

/** Makes a match by hand, by the same rules as any other. Someone who hasn't said yes to the Operator is asked, as always. */
export async function forceMatch(ctx: OperatorCtx, x: { askerId: string; otherId: string; startsAt: Date; facilityId: string; kind: "match" | "hit"; bothAgreed: boolean }): Promise<Done> {
  const people = await ctx.sql<PlayerRow[]>`select * from player where id in (${x.askerId}, ${x.otherId}) and market_id = ${ctx.marketId} and deleted_at is null`;
  const as = (id: string): PlayerCtx => { const me = people.find((p) => p.id === id) ?? refuse("not_found"); return { ...ctx, me, playerId: id }; };
  const [asker, other] = [as(x.askerId), as(x.otherId)];
  try {
    // The column has always allowed "operator"; the type `ask` takes does not name it yet.
    const { matchId } = await ask(asker, { playerId: x.otherId, startsAt: x.startsAt, facilityId: x.facilityId, kind: x.kind, source: "operator" as "talk" });
    if (x.bothAgreed) {
      await accept(other, matchId);
      // They were never asked, so what is waiting to go to them says that it's on.
      await ctx.sql`update notification_delivery set template = 'ask_accepted' where player_id = ${x.otherId} and template = 'asked_to_play' and link = ${`/match/${matchId}`}`;
    }
    return { about: [x.askerId, x.otherId], answer: { matchId } };
  } catch (e) {
    // Written for a Player, these would tell the Operator "you already play then".
    if (e instanceof Refusal && e.code !== "too_often") refuse("cant_pair", e.code);
    throw e;
  }
}

// People -------------------------------------------------------------------------------------------
async function setPause(ctx: OperatorCtx, id: string, paused: boolean): Promise<void> {
  const { sql, now } = ctx, standing = async () => (await commitmentOf(ctx, [id])).get(id)!.standing, from = await standing();
  await sql`update player set paused_at = ${paused ? now : null} where id = ${id}`;
  await emit(ctx, "commitment_changed", { from, to: await standing(), policy_version: ctx.policy.version }, { playerId: id });
  if (paused) {
    // Matches already agreed are left alone: the other person is counting on one, and calling it off would tell them why.
    await sql`update match set state = case when a_id = ${id} then 'cancelled' else 'expired' end, cancelled_by = case when a_id = ${id} then 0 end,
      cancel_reason = case when a_id = ${id} then 'withdrawn' end, closed_at = ${now} where state = 'asked' and ${id} in (a_id, b_id)`;
    await notify(ctx, { to: id, template: "matching_on_hold", params: {}, link: "/me", urgent: true });
  } else {
    await lookAgain(ctx, id);
    await notify(ctx, { to: id, template: "matching_back", params: {}, link: "/" });
  }
}
export async function pausePlayer(ctx: OperatorCtx, x: { id: string; paused: boolean }): Promise<Done> {
  const [p] = await lock(ctx, [x.id]);
  if (!p || p.deleted_at) refuse("not_found");
  if ((p.paused_at !== null) === x.paused) refuse("already_done");
  await setPause(ctx, x.id, x.paused);
  return { about: [x.id] };
}

/** Out for good. The sign-in is kept, and nothing else to reach them by, so the same person can't join again. */
async function removePlayer(ctx: OperatorCtx, id: string): Promise<void> {
  const { sql, now } = ctx;
  const waiting = async () => (await sql<{ id: string }[]>`select distinct case when a_id = ${id} then b_id else a_id end as id from match where ${id} in (a_id, b_id) and state in ('asked', 'scheduled')`).map((r) => r.id);
  const others = await waiting();
  if ((await lock(ctx, [id, ...others])).find((p) => p.id === id)?.deleted_at) return;
  // Someone asked in the instant before the lock. Taking their lock now, out of order, could deadlock.
  if ((await waiting()).some((o) => !others.includes(o))) refuse("unavailable");
  for (const other of others) await endAllBetween(ctx, id, other, true);
  // Offers of them to other people are let go within the minute, and those people looked at again (offers.ts).
  await sql`update offer set state = 'superseded', decided_at = ${now} where state in ('queued', 'live') and seeker_id = ${id}`;
  await sql`update player set deleted_at = ${now}, email = null, phone = null, phone_verified_at = null, sms_ok = false where id = ${id}`;
  await emit(ctx, "player_removed", {}, { playerId: id });
}

export const OUTCOMES = ["no_action", "warned", "paused", "removed"] as const;
export async function closeReport(ctx: OperatorCtx, x: { id: string; outcome: (typeof OUTCOMES)[number] }): Promise<Done> {
  const [r] = await ctx.sql<{ reporter_id: string; accused_id: string }[]>`select reporter_id, accused_id from report where id = ${x.id} and market_id = ${ctx.marketId}`;
  if (!r) refuse("not_found");
  // People before the report, the way reporting takes them.
  if (x.outcome === "removed") await removePlayer(ctx, r.accused_id);
  if (x.outcome === "paused") { const [p] = await lock(ctx, [r.accused_id]); if (p && !p.paused_at && !p.deleted_at) await setPause(ctx, r.accused_id, true); }
  const closed = await ctx.sql`update report set state = 'closed', outcome = ${x.outcome}, closed_at = ${ctx.now} where id = ${x.id} and state = 'open' returning 1`;
  if (!closed.length) refuse("already_done");
  // Never against the accused, who can read what time was spent on them.
  return { about: [r.reporter_id] };
}

// The place ----------------------------------------------------------------------------------------
export type CourtChange = { name?: string | undefined; meetAt?: string | undefined; hasLights?: boolean | undefined; surface?: "hard" | "clay" | "grass" | "carpet" | undefined; limitMinutes?: number | null | undefined; active?: boolean | undefined };
/** Answers with how many agreed matches are still to be played there, since a change may matter to them. */
async function changeCourt(ctx: OperatorCtx, id: string, c: CourtChange): Promise<{ matchesThere: number }> {
  const next = Object.fromEntries(Object.entries({ name: c.name, meet_at: c.meetAt, has_lights: c.hasLights, surface: c.surface, limit_minutes: c.limitMinutes, active: c.active }).filter(([, v]) => v !== undefined));
  const [court] = await ctx.sql`update facility set ${ctx.sql(next)} where id = ${id} and market_id = ${ctx.marketId} returning 1`;
  if (!court) refuse("not_found");
  const [n] = await ctx.sql<{ n: number }[]>`select count(*)::int as n from match where facility_id = ${id} and state = 'scheduled' and starts_at > ${ctx.now}`;
  return { matchesThere: n!.n };
}
export const editCourt = async (ctx: OperatorCtx, id: string, change: CourtChange): Promise<Done> => ({ about: [], answer: await changeCourt(ctx, id, change) });

const meaning = ({ field, value }: Correction): CourtChange => {
  switch (field) {
    case "has_lights": return { hasLights: value === "yes" };
    case "surface": return { surface: value };
    case "limit_minutes": return { limitMinutes: value === "none" ? null : Number(value) };
    case "closed": return { active: value === "no" };
  }
};
/** One answer settles it for everyone who said the same. */
export async function settleCorrection(ctx: OperatorCtx, x: { id: string; use: boolean }): Promise<Done> {
  const same = await ctx.sql<Array<Correction & { facility_id: string; player_id: string }>>`
    update court_correction c set state = ${x.use ? "accepted" : "rejected"} from court_correction it join facility f on f.id = it.facility_id
    where it.id = ${x.id} and f.market_id = ${ctx.marketId} and c.state = 'open' and it.state = 'open' and (c.facility_id, c.field, c.value) = (it.facility_id, it.field, it.value) returning c.*`;
  if (!same.length) refuse("already_done");
  return { about: [...new Set(same.map((c) => c.player_id))], ...(x.use && { answer: await changeCourt(ctx, same[0]!.facility_id, meaning(same[0]!)) }) };
}
export async function setMarket(ctx: OperatorCtx, x: { autoOffers: boolean; reviewOneIn: number }): Promise<Done> {
  await ctx.sql`update market set auto_offers = ${x.autoOffers}, review_one_in = ${x.reviewOneIn} where id = ${ctx.marketId}`;
  return { about: [] };
}
export async function handleFeedback(ctx: OperatorCtx, { id }: { id: string }): Promise<Done> {
  const [f] = await ctx.sql<{ player_id: string }[]>`update feedback set state = 'closed' where id = ${id} and market_id = ${ctx.marketId} and state = 'open' returning player_id`;
  return f ? { about: [f.player_id] } : refuse("already_done");
}
