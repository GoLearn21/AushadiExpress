/**
 * What the score was, agreed by both. The server fingerprints both reports itself, so two honest
 * people can only disagree about tennis, never about app versions. Disagreement goes to a person.
 */
import { ulid } from "ulid";
import { digest, mirror, type ScoreReport, type Side } from "@rally/domain/canon";
import { plausible, ratingWeight, scoreWords, winner } from "@rally/domain/score";
import type { Ctx, PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { notify } from "../notify.js";
import { refuse } from "../refusal.js";
import { recordOutcome } from "./commitment.js";
import { dispute, lockMatch, type MatchRow } from "./matches.js";

type Attestation = { side: Side; report: ScoreReport; digest: string; received_at: Date };
type Feel = "tougher" | "same" | "easier";
export type Reported = { state: "awaiting_countersign" | "confirmed" | "disputed" };

const DAY = 86_400_000;
const reports = (ctx: Ctx, matchId: string) => ctx.sql<Attestation[]>`select side, report, digest, received_at from attestation where match_id = ${matchId} order by received_at`;
const nameOf = async (ctx: Ctx, id: string) => (await ctx.sql<{ first_name: string }[]>`select first_name from player where id = ${id}`)[0]!.first_name;

async function openForScore(ctx: PlayerCtx, matchId: string) {
  const m = await lockMatch(ctx, matchId);
  if (m.match.kind === "hit") refuse("no_score_needed");
  if (m.match.state === "asked") refuse("not_yet");
  if (m.match.state !== "scheduled" && m.match.state !== "awaiting_countersign") refuse("already_done");
  if (ctx.now < m.match.starts_at) refuse("not_yet");
  return m;
}

/** `mine` has the reporter's own games first. Until the other person answers, it can be sent again to fix a slip. */
export async function report(ctx: PlayerCtx, { matchId, mine, feel, sure }: {
  matchId: string; mine: ScoreReport; feel?: Feel | undefined;
  /** They have been told their opponent says the opposite, and stand by it. */
  sure?: boolean | undefined;
}): Promise<Reported> {
  if (!plausible(mine)) refuse("impossible_score");
  const { match, side, themId } = await openForScore(ctx, matchId);
  const score = side === 0 ? mine : mirror(mine), print = digest(match.id, score);
  const theirs = (await reports(ctx, match.id)).find((a) => a.side !== side);
  // The same games the other way round is nearly always a slip, and a Dispute costs a person's time.
  if (theirs && theirs.digest !== print.hex && !sure && digest(match.id, mirror(score)).hex === theirs.digest) refuse("score_reversed");

  const row = { id: ulid(), match_id: match.id, player_id: ctx.playerId, side, canon: print.canon, report: ctx.sql.json(score as never), digest: print.hex, feel: feel ?? null, received_at: ctx.now };
  await ctx.sql`insert into attestation ${ctx.sql(row)} on conflict (match_id, side) do update
    set report = excluded.report, digest = excluded.digest, canon = excluded.canon, feel = coalesce(excluded.feel, attestation.feel), received_at = excluded.received_at`;
  await emit(ctx, "score_reported", { outcome: score.outcome, canon: print.canon }, { matchId: match.id });
  // A score from either of them says they played, so a no-show can't count by itself any more.
  const [claim] = await ctx.sql<{ accused_id: string }[]>`select accused_id from no_show where match_id = ${match.id} and state = 'open'`;
  if (claim) await dispute(ctx, match, claim.accused_id, ctx.playerId);

  if (!theirs) {
    await ctx.sql`update match set state = 'awaiting_countersign' where id = ${match.id}`;
    await notify(ctx, { to: themId, template: "score_to_agree", params: { name: ctx.me.first_name, score: scoreWords(score, side === 0 ? 1 : 0) }, link: `/match/${match.id}`, once: `score:${match.id}:${print.hex.slice(0, 16)}` });
    return { state: "awaiting_countersign" };
  }
  if (theirs.digest === print.hex) return settle(ctx, match, score, "mutual");
  await ctx.sql`update match set state = 'disputed' where id = ${match.id}`;
  await emit(ctx, "score_disputed", {}, { matchId: match.id });
  await played(ctx, match, "both");
  for (const [to, name] of [[themId, ctx.me.first_name], [ctx.playerId, await nameOf(ctx, themId)]] as const)
    await notify(ctx, { to, template: "score_disputed", params: { name }, link: `/match/${match.id}`, once: `disputed:${match.id}:${to}` });
  await notify(ctx, { to: "operator", template: "op_dispute", params: { match: match.id }, link: `/operator/match/${match.id}`, once: `op-dispute:${match.id}` });
  return { state: "disputed" };
}

export type ScoreSoFar = {
  /** Each from my side: my games first. */
  mine: { report: ScoreReport; words: string } | null;
  /** `seen` goes back with "That's right", so nobody agrees to a score they weren't shown. */
  theirs: { report: ScoreReport; words: string; seen: string } | null;
  settled: { words: string; won: boolean | null; how: string } | null;
};
export async function read(ctx: PlayerCtx, matchId: string): Promise<ScoreSoFar> {
  const [m] = await ctx.sql<MatchRow[]>`select * from match where id = ${matchId} and ${ctx.playerId} in (a_id, b_id)`;
  if (!m) refuse("not_found");
  const side: Side = m.a_id === ctx.playerId ? 0 : 1, sent = await reports(ctx, matchId);
  const from = (a: Attestation) => ({ report: side === 0 ? a.report : mirror(a.report), words: scoreWords(a.report, side) });
  const mine = sent.find((a) => a.side === side), theirs = sent.find((a) => a.side !== side), result = m.result as (ScoreReport & { winner: Side | null }) | null;
  return {
    mine: mine ? from(mine) : null, theirs: theirs ? { ...from(theirs), seen: theirs.digest } : null,
    settled: result && m.resolution ? { words: scoreWords(result, side), won: result.winner === null ? null : result.winner === side, how: m.resolution } : null,
  };
}

/** "That's right." Names the exact score on the screen, so it can't agree to one that has since changed. */
export async function agree(ctx: PlayerCtx, { matchId, seen, feel }: { matchId: string; seen: string; feel?: Feel | undefined }): Promise<Reported> {
  const { match, side } = await openForScore(ctx, matchId);
  const theirs = (await reports(ctx, match.id)).find((a) => a.side !== side) ?? refuse("not_your_turn");
  if (theirs.digest !== seen) refuse("score_changed");
  return report(ctx, { matchId, mine: side === 0 ? theirs.report : mirror(theirs.report), feel });
}

const played = async (ctx: Ctx, m: MatchRow, saidBy: string) => {
  for (const [playerId, opponentId] of [[m.a_id, m.b_id], [m.b_id, m.a_id]] as const)
    await recordOutcome(ctx, { playerId, opponentId, matchId: m.id, outcome: "played", saidBy, at: m.starts_at });
};

/** The one place a result becomes final. The caller holds both people and the match. */
async function settle(ctx: Ctx, m: MatchRow, score: ScoreReport, how: "mutual" | "auto_confirmed" | "ruled"): Promise<Reported> {
  await ctx.sql`update match set state = 'confirmed', result = ${ctx.sql.json({ ...score, winner: winner(score) } as never)}, resolution = ${how}, rating_weight = ${ratingWeight(score)}, closed_at = ${ctx.now} where id = ${m.id}`;
  await played(ctx, m, how === "mutual" ? "both" : how === "ruled" ? "operator" : "clock");
  if (how === "mutual") {
    await emit(ctx, "score_countersigned", { outcome: score.outcome }, { matchId: m.id });
    const themId = ctx.playerId === m.a_id ? m.b_id : m.a_id;
    await notify(ctx, { to: themId, template: "score_settled", params: { name: await nameOf(ctx, ctx.playerId!) }, link: `/match/${m.id}`, once: `settled:${m.id}` });
  } else if (how === "auto_confirmed") await emit(ctx, "score_auto_confirmed", { outcome: score.outcome }, { matchId: m.id, playerId: null });
  return { state: "confirmed" };
}

/** An Operator decides a Dispute: a score, or that it can't be known and counts for nobody. */
export async function rule(ctx: Ctx, { matchId, score, by }: { matchId: string; score: ScoreReport | null; by: string }): Promise<void> {
  if (score && !plausible(score)) refuse("impossible_score");
  const match = await lockForClock(ctx, matchId, "disputed");
  if (!match) refuse("already_done");
  await ctx.sql`insert into ruling ${ctx.sql({ id: ulid(), match_id: matchId, by_operator: by, report: score && ctx.sql.json(score as never), resolution: score ? "ruled" : "voided", at: ctx.now })}`;
  if (score) await settle(ctx, match, score, "ruled");
  else {
    await ctx.sql`update match set state = 'confirmed', resolution = 'voided', rating_weight = 0, closed_at = ${ctx.now} where id = ${matchId}`;
    await played(ctx, match, "operator");
  }
  await emit(ctx, "dispute_ruled", { resolution: score ? "ruled" : "voided" }, { matchId, playerId: null });
}

/** People first, then the match: the same order everything else locks in. Null if it has moved on. */
async function lockForClock(ctx: Ctx, matchId: string, state: MatchRow["state"]): Promise<MatchRow | null> {
  await ctx.sql`select 1 from player where id in (select unnest(array[a_id, b_id]) from match where id = ${matchId}) order by id for update`;
  const [m] = await ctx.sql<MatchRow[]>`select * from match where id = ${matchId} and market_id = ${ctx.marketId} and state = ${state} for update`;
  return m ?? null;
}

export const scoreJobs: Job[] = [{
  name: "score_auto_confirm", every: "minute",
  async run(ctx) {
    let n = 0;
    // Counted from when the server heard, never from the phone's clock.
    const silent = await ctx.sql<{ match_id: string; report: ScoreReport; doubted: boolean }[]>`
      select t.match_id, t.report, exists (select from no_show s where s.match_id = m.id and s.state = 'contested') as doubted from match m join attestation t on t.match_id = m.id
      where m.market_id = ${ctx.marketId} and m.state = 'awaiting_countersign' and t.received_at <= ${new Date(ctx.now.getTime() - ctx.policy.autoConfirmDays * DAY)} order by m.id limit 200`;
    for (const s of silent) {
      const m = await lockForClock(ctx, s.match_id, "awaiting_countersign");
      if (!m) continue;
      // One says it was won, the other says nobody came. Silence settles nothing, so it counts for nobody.
      if (s.doubted) await ctx.sql`update match set state = 'cancelled', resolution = 'voided', rating_weight = 0, closed_at = ${ctx.now} where id = ${m.id}`;
      else await settle(ctx, m, s.report, "auto_confirmed");
      n++;
    }
    // A hit has no score, and some matches never get one. Nobody said otherwise, so it was played.
    const quiet = await ctx.sql<{ id: string }[]>`
      select id from match m where market_id = ${ctx.marketId} and state = 'scheduled' and a_confirmed_at is not null and b_confirmed_at is not null
        and starts_at <= ${ctx.now}::timestamptz - case when kind = 'hit' then interval '3 days' else make_interval(days => ${ctx.policy.disputeDays}) end
        and not exists (select from no_show s where s.match_id = m.id and s.state in ('open', 'contested')) order by id limit 200`;
    for (const { id } of quiet) {
      const m = await lockForClock(ctx, id, "scheduled");
      if (!m) continue;
      await ctx.sql`update match set state = 'confirmed', resolution = ${m.kind === "hit" ? "mutual" : "voided"}, rating_weight = 0, closed_at = ${ctx.now} where id = ${id}`;
      await played(ctx, m, "clock"); n++;
    }
    return n;
  },
}];
