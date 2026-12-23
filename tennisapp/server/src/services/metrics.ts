/**
 * Whether Rally works, in a dozen numbers. Each says what it counts and how sure we are of it, and none
 * is shown until there is enough behind it to mean something (story 126). Synthetic Markets never count.
 */
import { createHash } from "node:crypto";
import { wilson } from "@rally/domain/stats";
import { ulid } from "ulid";
import type { Ctx, OperatorCtx } from "../capability.js";
import { refuse } from "../refusal.js";
import { looking, nothingThisWeek, reached } from "./ops.js";
import type { Done } from "./ops/actions.js";
import { when } from "./ops/say.js";

const DAY = 86_400_000;
const ENOUGH = 50, LOOK_BACK = 90;

const RATES = {
  first_week_match: ["A match in their first week", "Of Players who joined at least a week ago, how many played within seven days."],
  first_offer: ["First Offer in time", "Of Players who told us when they're free, how many were sent an Offer before the first Offer counts as overdue."],
  offers_accepted: ["Offers accepted", "Of Offers a Player saw and that are over, how many they said yes to. No and no answer both count as not."],
  asks_accepted: ["Asks accepted", "Of asks from one Player to another that are over, how many got a yes. Ones taken back don't count."],
  matches_confirmed: ["Matches confirmed", "Of agreed matches nobody had called off, how many both Players confirmed the evening before."],
  matches_kept: ["Matches kept", "Of matches both confirmed, how many were played. Rain, a closed court and matches where nobody could say who came are left out."],
  countersigned: ["Scores agreed within a week", "Of scores sent at least a week ago, how many the other Player agreed to within seven days."],
  rematch: ["Rematch within a month", "Of pairs who played at least 30 days ago, how many played each other again within 30 days."],
  no_offer: ["No Offer this week", "Of Players who are looking and joined at least a week ago, how many had no Offer and no match in seven days."],
  messages_failed: ["Messages that didn't arrive", "Of messages to Players that we tried to send, how many never went."],
  turns_understood: ["Spoken turns understood", "Of things Players said out loud, how many Rally could make sense of."],
} as const;
type RateId = keyof typeof RATES;
const MINUTES = { title: "Support minutes", means: "Your minutes in the last 30 days, for each Player who did something in that time." };

export type Metric = {
  id: RateId | "support_minutes"; title: string; means: string;
  /** How many it is out of. */
  n: number;
  /** All null until n is 50. `rate` is 0 to 1, or minutes for support_minutes, which has no range. */
  rate: number | null; low: number | null; high: number | null;
  say: string;
};
export type Metrics = {
  since: string; metrics: Metric[];
  experiments: Array<{ key: string; from: string; to: string | null; arms: Array<{ arm: string; markets: number; metrics: Metric[] }> }>;
};

type Count = { k: number; n: number };
type Counts = Map<string, Map<string, Count>>;
/** How many, and out of how many, per metric per Market. Only what began in this time and has had long enough to end. */
async function counts(ctx: Ctx, from: Date, to: Date, only: string | null): Promise<Counts> {
  const { sql, now } = ctx, by = (days: number) => new Date(Math.min(to.getTime(), now.getTime() - days * DAY)), hours = ctx.policy.firstOfferHours, month = new Date(now.getTime() - 30 * DAY);
  const rows = await sql<Array<Count & { id: string; market_id: string }>>`
    with here as (select id from market where not synthetic and (${only}::text is null or id = ${only})),
    p as (select * from player where not synthetic and market_id in (select id from here)),
    m as (select m.*, sure, unclear, starts_at <= ${now} and (state in ('awaiting_countersign', 'disputed', 'confirmed') or (state = 'scheduled' and sure and not unclear)) as played
      from match m cross join lateral (select a_confirmed_at is not null and b_confirmed_at is not null as sure, exists (select from no_show s where s.match_id = m.id and s.state in ('open', 'contested')) or (m.state = 'cancelled' and m.resolution is not distinct from 'voided') as unclear) x
      where a_id in (select id from p) and b_id in (select id from p)),
    said as (select e.player_id, e.market_id, min(e.at) as at from domain_event e where e.type in ('availability_saved', 'search_started') and e.player_id in (select id from p) group by 1, 2),
    sent as (select o.seeker_id, min(coalesce((select min(e.at) from domain_event e where e.player_id = o.seeker_id and e.type = 'offer_released' and e.offer_id = o.id), o.created_at)) as at
      from offer o where ${reached(ctx)} group by 1),
    scored as (select match_id, min(received_at) as first, count(*) = 2 and count(distinct digest) = 1 and max(received_at) <= min(received_at) + interval '7 days' as agreed from attestation group by 1),
    pairs as (select market_id, least(a_id, b_id) as x, greatest(a_id, b_id) as y, min(starts_at) as first from m where played and starts_at >= ${from} group by 1, 2, 3),
    each (id, market_id, yes) as (
      select 'first_week_match', p.market_id, exists (select from m where p.id in (m.a_id, m.b_id) and m.played and m.starts_at < p.created_at + interval '7 days') from p where p.created_at >= ${from} and p.created_at < ${by(7)}
      union all select 'first_offer', s.market_id, coalesce(sent.at <= s.at + make_interval(hours => ${hours}), false) from said s left join sent on sent.seeker_id = s.player_id where s.at >= ${from} and s.at < ${by(hours / 24)}
      union all select 'offers_accepted', o.market_id, o.state = 'accepted' from offer o where o.state in ('accepted', 'declined', 'lapsed') and o.seeker_id in (select id from p) and o.created_at >= ${from} and o.created_at < ${to}
      union all select 'asks_accepted', market_id, state not in ('declined', 'expired') from m where source <> 'operator' and state <> 'asked' and cancel_reason is distinct from 'withdrawn' and created_at >= ${from} and created_at < ${to}
      union all select 'matches_confirmed', market_id, sure from m where (sure or cancel_reason = 'unconfirmed') and starts_at <= ${now} and starts_at >= ${from} and starts_at < ${to}
      union all select 'matches_kept', market_id, played from m where sure and not unclear and coalesce(cancel_reason, '') not in ('rain', 'court_closed') and starts_at <= ${now} and starts_at >= ${from} and starts_at < ${to}
      union all select 'countersigned', m.market_id, t.agreed from scored t join m on m.id = t.match_id where t.first >= ${from} and t.first < ${by(7)}
      union all select 'rematch', q.market_id, exists (select from m where m.played and least(m.a_id, m.b_id) = q.x and greatest(m.a_id, m.b_id) = q.y and m.starts_at > q.first and m.starts_at <= q.first + interval '30 days') from pairs q where q.first < ${by(30)}
      union all select 'no_offer', p.market_id, ${nothingThisWeek(ctx)} from p where ${looking(ctx)}
      union all select 'messages_failed', d.market_id, d.state = 'failed' from notification_delivery d where d.state in ('sent', 'failed') and d.player_id in (select id from p) and d.created_at >= ${from} and d.created_at < ${to}
      union all select 'turns_understood', e.market_id, e.props ->> 'heard_as' <> 'unknown' from domain_event e where e.type = 'turn_taken' and e.props ->> 'typed' = 'false' and e.player_id in (select id from p) and e.at >= ${from} and e.at < ${to})
    select id, market_id, count(*) filter (where yes)::int as k, count(*)::int as n from each group by 1, 2
    union all select 'support_minutes', here.id, (select coalesce(sum(seconds), 0) from support_minutes s where s.market_id = here.id and s.at > ${month})::int,
      (select count(distinct e.player_id) from domain_event e where e.market_id = here.id and e.at > ${month} and e.type = any(${ACTIVE}) and e.player_id in (select id from p))::int from here`;
  const out: Counts = new Map();
  for (const { id, market_id, k, n } of rows) out.set(id, (out.get(id) ?? new Map<string, Count>()).set(market_id, { k, n }));
  return out;
}
/** Things a Player does, as opposed to things that happen to one. */
const ACTIVE = ["joined", "availability_saved", "availability_confirmed", "turn_taken", "hold_seen", "reveal_reached", "asked", "ask_accepted", "ask_declined", "offer_accepted", "offer_declined", "match_confirmed_by_player", "score_reported"];

const percent = (x: number) => `${Math.round(x * 100)}%`;
/** Adds up the Markets asked for. */
function measured(c: Counts, markets: (id: string) => boolean): Metric[] {
  const total = (id: string): Count => [...(c.get(id) ?? [])].filter(([m]) => markets(m)).reduce((s, [, x]) => ({ k: s.k + x.k, n: s.n + x.n }), { k: 0, n: 0 });
  const none = { rate: null, low: null, high: null, say: "Not enough yet" }, spent = total("support_minutes"), each = spent.k / 60 / spent.n;
  return [
    ...(Object.entries(RATES) as Array<[RateId, readonly [string, string]]>).map(([id, [title, means]]): Metric => {
      const { k, n } = total(id), w = n < ENOUGH ? null : wilson(k, n);
      return { id, title, means, n, ...(w ? { ...w, say: `${percent(w.rate)}, and very likely between ${percent(w.low)} and ${percent(w.high)}` } : none) };
    }),
    { id: "support_minutes", ...MINUTES, n: spent.n, ...none, ...(spent.n >= ENOUGH && { rate: each, say: `${each.toFixed(1)} minutes` }) },
  ];
}

type Experiment = { key: string; arms: string[]; starts_at: Date; ends_at: Date | null };
/** The same Market is always in the same arm, and nobody has to remember which. */
export const armOf = (marketId: string, e: Pick<Experiment, "key" | "arms">): string => e.arms[createHash("sha256").update(`${marketId}:${e.key}`).digest().readUInt32BE(0) % e.arms.length]!;
const real = async (ctx: Ctx) => (await ctx.sql<{ id: string }[]>`select id from market where not synthetic order by id`).map((m) => m.id);

/** Every real Market together, or only the one named. Arms are whole Markets, so they are always compared across all of them. */
export async function metrics(ctx: OperatorCtx, { marketId }: { marketId?: string | undefined }): Promise<Metrics> {
  const { now, market: { timezone: tz } } = ctx, from = new Date(now.getTime() - LOOK_BACK * DAY), ids = await real(ctx), experiments = [];
  for (const e of await ctx.sql<Experiment[]>`select key, arms, starts_at, ends_at from experiment where starts_at <= ${now} order by starts_at desc limit 5`) {
    const c = await counts(ctx, e.starts_at, e.ends_at && e.ends_at < now ? e.ends_at : now, null);
    experiments.push({ key: e.key, from: when(e.starts_at, now, tz), to: e.ends_at && when(e.ends_at, now, tz),
      arms: e.arms.map((arm) => ({ arm, markets: ids.filter((m) => armOf(m, e) === arm).length, metrics: measured(c, (m) => armOf(m, e) === arm) })) });
  }
  return { since: when(from, now, tz), metrics: measured(await counts(ctx, from, now, marketId ?? null), () => true), experiments };
}

const FEWEST_MARKETS = 8;
/** One at a time, so a difference has one explanation. Arms are whole Markets, because Players in one play each other. */
export async function createExperiment(ctx: OperatorCtx, x: { key: string; arms: string[]; startsAt: Date; endsAt: Date }): Promise<Done> {
  const ids = await real(ctx);
  if (ids.length < FEWEST_MARKETS) refuse("too_few_markets", { markets: ids.length });
  if (x.startsAt < ctx.now || x.endsAt <= x.startsAt) refuse("bad_input", [{ at: "startsAt", is: "has to be now or later, and before it ends" }]);
  await ctx.sql`select pg_advisory_xact_lock(hashtext('experiment'))`;
  const [clash] = await ctx.sql<{ key: string }[]>`select key from experiment where key = ${x.key} or (starts_at < ${x.endsAt} and (ends_at is null or ends_at > ${x.startsAt})) order by key = ${x.key} desc limit 1`;
  if (clash) refuse(clash.key === x.key ? "already_done" : "experiment_running", { key: clash.key });
  await ctx.sql`insert into experiment ${ctx.sql({ key: x.key, arms: x.arms, starts_at: x.startsAt, ends_at: x.endsAt })}`;
  return { about: [], answer: { arms: x.arms.map((arm) => ({ arm, markets: ids.filter((m) => armOf(m, x) === arm) })) } };
}

// What we learned -----------------------------------------------------------------------------------
export type Learning = { question: string; policyBefore: number; policyAfter: number; n: number; effect: string; decision: string; savedQuery: string };
export async function addLearning(ctx: OperatorCtx, l: Learning): Promise<Done> {
  const known = await ctx.sql`select 1 from policy where version in (${l.policyBefore}, ${l.policyAfter})`;
  if (known.length !== new Set([l.policyBefore, l.policyAfter]).size) refuse("bad_input", [{ at: "policyAfter", is: "has to be a policy version that exists, and so does the one before" }]);
  const id = ulid();
  await ctx.sql`insert into learning ${ctx.sql({ id, question: l.question, policy_before: l.policyBefore, policy_after: l.policyAfter, n: l.n, effect: l.effect, decision: l.decision, saved_query: l.savedQuery, at: ctx.now })}`;
  return { about: [], answer: { id } };
}
export async function learnings(ctx: OperatorCtx): Promise<{ learnings: Array<Learning & { id: string; when: string }> }> {
  const rows = await ctx.sql<Array<Learning & { id: string; at: Date }>>`select id, question, policy_before as "policyBefore", policy_after as "policyAfter", n, effect, decision, saved_query as "savedQuery", at from learning order by at desc, id desc limit 200`;
  return { learnings: rows.map(({ at, ...l }) => ({ ...l, when: when(at, ctx.now, ctx.market.timezone) })) };
}
