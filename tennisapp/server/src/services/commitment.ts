/** The commitment grade from recorded outcomes (ADR-038). Only a Player's own misses are ever returned to them. */
import { assess, type Commitment, type CommitmentEvent, type Outcome } from "@rally/domain/commitment";
import { ulid } from "ulid";
import type { Ctx } from "../capability.js";
import { emit } from "../events.js";
import { notify } from "../notify.js";

type Row = { id: string; mark_held: boolean; paused_at: Date | null; events: CommitmentEvent[] };

const read = (ctx: Ctx, playerIds: string[]) => ctx.sql<Row[]>`
  select p.id, p.mark_held, p.paused_at, coalesce(e.events, '[]') as events
  from player p left join lateral (
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('atMs', (extract(epoch from c.at) * 1000)::bigint, 'matchId', c.match_id, 'opponentId', c.opponent_id,
      'outcome', c.outcome, 'noticeHours', c.notice_hours))) as events
    from commitment_event c where c.player_id = p.id and c.superseded_at is null
  ) e on true
  where p.id = any(${playerIds})`;

const rules = (ctx: Ctx) => ({ ...ctx.policy.commitment, version: ctx.policy.version });
/** Whether someone is paused is a stored fact: it ends when the Operator has talked to them, not when a sum changes. */
function judge(ctx: Ctx, r: Row): Commitment {
  const p = rules(ctx), earned = assess(r.events, ctx.now.getTime(), r.mark_held, { ...p, pause: { ...p.pause, noShows: Infinity } });
  return r.paused_at ? { ...earned, standing: "paused" } : earned;
}

export async function commitmentOf(ctx: Ctx, playerIds: string[]): Promise<Map<string, Commitment>> {
  return new Map((await read(ctx, playerIds)).map((r) => [r.id, judge(ctx, r)]));
}

/**
 * Writes what happened for one Player in one match, replacing any earlier outcome for it, and
 * re-derives the mark and any pause. The caller holds the Player's row lock.
 */
export async function recordOutcome(ctx: Ctx, o: { playerId: string; opponentId: string; matchId: string; outcome: Outcome; noticeHours?: number; saidBy: "both" | "clock" | "operator" | string; at: Date }): Promise<void> {
  const [was] = await read(ctx, [o.playerId]);
  if (!was) return;
  const [earlier] = await ctx.sql<{ outcome: Outcome }[]>`update commitment_event set superseded_at = ${ctx.now}
    where match_id = ${o.matchId} and player_id = ${o.playerId} and superseded_at is null returning outcome`;
  await ctx.sql`insert into commitment_event ${ctx.sql({ id: ulid(), player_id: o.playerId, opponent_id: o.opponentId, match_id: o.matchId, outcome: o.outcome,
    notice_hours: o.noticeHours ?? null, said_by: o.saidBy, at: o.at })}`;
  const [now] = await read(ctx, [o.playerId]);

  // Only a new no-show pauses, and only taking one back un-pauses: a talk with the Operator is not undone by the next match.
  const tooMany = assess(now!.events, ctx.now.getTime(), was.mark_held, rules(ctx)).standing === "paused";
  const pausing = tooMany && was.paused_at === null && o.outcome === "no_show" && earlier?.outcome !== "no_show";
  const freed = !tooMany && earlier?.outcome === "no_show" && o.outcome !== "no_show";
  const paused_at = pausing ? ctx.now : freed ? null : was.paused_at;
  const before = judge(ctx, was).standing, after = judge(ctx, { ...now!, paused_at }).standing;
  const held = judge(ctx, { ...now!, paused_at: null }).standing === "reliable";
  await ctx.sql`update player set mark_held = ${held}, mark_policy_version = ${ctx.policy.version}, paused_at = ${paused_at} where id = ${o.playerId}`;
  if (before !== after) await emit(ctx, "commitment_changed", { from: before, to: after, policy_version: ctx.policy.version }, { playerId: o.playerId, matchId: o.matchId });
  if (!pausing) return;

  await ctx.sql`update match set state = case when a_id = ${o.playerId} then 'cancelled' else 'expired' end, cancelled_by = case when a_id = ${o.playerId} then 0 end,
    cancel_reason = case when a_id = ${o.playerId} then 'withdrawn' end, closed_at = ${ctx.now} where state = 'asked' and ${o.playerId} in (a_id, b_id)`;
  await notify(ctx, { to: o.playerId, template: "matching_paused", params: {}, link: "/me", urgent: true, once: `paused:${o.playerId}:${o.matchId}` });
  await notify(ctx, { to: "operator", template: "op_paused", params: { player: o.playerId }, link: `/operator/player/${o.playerId}`, once: `op-paused:${o.playerId}:${o.matchId}` });
}
