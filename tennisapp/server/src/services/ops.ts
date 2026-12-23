/** What is waiting for the Operator, as queues with one next thing to do in each; and the jobs that keep the place tidy. */
import type { ScoreReport } from "@rally/domain/canon";
import { isoDay, localNow } from "@rally/domain/zone";
import type { Ctx, Market, OperatorCtx } from "../capability.js";
import { jobs, type Job } from "../jobs.js";
import { notify, render, type Template } from "../notify.js";
import { FEEDBACK, type FeedbackId } from "./feedback.js";
import { hasTimes } from "./matcher.js";
import { REPORT_WORDS, channelWords, correctionWords, due, scoreSaid, when } from "./ops/say.js";
import { rule } from "./scores.js";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** More than anyone gets through before looking again. The count is always the whole queue. */
const MOST = 50;
/** Notes are put together from pieces that don't know they start a sentence. */
const sentences = (note: string) => note.replace(/(^|\. )([a-z])/g, (_, gap: string, x: string) => gap + x.toUpperCase());

type Who = { id: string; firstName: string };
export type Item = {
  id: string; title: string; note: string;
  due: string | null;
  /** Can't wait: drawn first and loudest. */
  urgent: boolean;
  people: Who[];
  matchId: string | null;
  /** Dispute only: what each said. `score` is from side a, ready to send back as the ruling. */
  versions?: Array<{ by: Who; words: string; score: ScoreReport }>;
};
export type QueueId = "reports" | "disputes" | "no_shows" | "paused" | "offers" | "first_offers" | "no_offer" | "courts" | "feedback" | "jobs" | "messages";
export type Queue = { id: QueueId; title: string; /** The next thing to do. */ next: string; count: number; items: Item[] };
type JobCtx = Ctx & { marketId: string };

/** Offers that got as far as being seen. */
export const reached = (ctx: Ctx) => ctx.sql`o.state in ('live', 'accepted', 'declined', 'lapsed')`;
/** `p` has said when they're free, and has been here long enough to have had an Offer this week. */
export const looking = (ctx: Ctx) => ctx.sql`p.deleted_at is null and p.paused_at is null and p.created_at <= ${weekAgo(ctx)} and ${hasTimes(ctx)}`;
/** Nothing in front of `p` this week: no Offer, and no match or ask either. */
export const nothingThisWeek = (ctx: Ctx) => ctx.sql`
  not exists (select from offer o where o.seeker_id = p.id and ${reached(ctx)} and (o.state = 'live' or o.created_at > ${weekAgo(ctx)}))
  and not exists (select from match m where p.id in (m.a_id, m.b_id) and m.starts_at > ${weekAgo(ctx)} and m.state in ('asked', 'scheduled', 'awaiting_countersign', 'disputed', 'confirmed'))`;
const weekAgo = (ctx: Ctx) => new Date(ctx.now.getTime() - 7 * DAY);

async function queues(ctx: JobCtx, market: Market): Promise<Queue[]> {
  const { sql, now } = ctx, { id: here, timezone: tz } = market, at = (d: Date) => when(d, now, tz), ago = (ms: number) => new Date(now.getTime() - ms);
  const queue = <R extends { n: number }>(id: QueueId, title: string, next: string, rows: readonly R[], item: (r: R) => Pick<Item, "id" | "title" | "note"> & Partial<Item>): Queue =>
    ({ id, title, next, count: rows[0]?.n ?? 0, items: rows.map((r) => { const x = item(r); return { due: null, urgent: false, people: [], matchId: null, ...x, note: sentences(x.note) }; }) });
  type Pair = { n: number; id: string; a: Who; b: Who; starts_at: Date; court: string };
  const who = (p: "a" | "b" | "p") => sql`jsonb_build_object('id', ${sql(p)}.id, 'firstName', ${sql(p)}.first_name)`;
  const count = sql`count(*) over ()::int as n`, pair = sql`${count}, m.id, m.starts_at, f.name as court, ${who("a")} as a, ${who("b")} as b`;
  const from = sql`match m join player a on a.id = m.a_id join player b on b.id = m.b_id join facility f on f.id = m.facility_id`;

  const reports = await sql<{ n: number; id: string; category: string; severity: string; due_at: Date; match_id: string | null; a: Who; b: Who; created_at: Date }[]>`
    select ${count}, r.id, r.category, r.severity, r.due_at, r.match_id, r.created_at, ${who("a")} as a, ${who("b")} as b
    from report r join player a on a.id = r.reporter_id join player b on b.id = r.accused_id where r.market_id = ${here} and r.state = 'open' order by (r.severity = 'page_now') desc, r.due_at, r.id limit ${MOST}`;
  const disputes = await sql<Array<Pair & { since: Date; said: Array<{ side: 0 | 1; report: ScoreReport }> }>>`
    select ${pair}, t.since, t.said from ${from} cross join lateral (select max(received_at) as since, jsonb_agg(jsonb_build_object('side', side, 'report', report) order by side) as said from attestation where match_id = m.id) t
    where m.market_id = ${here} and m.state = 'disputed' order by t.since, m.id limit ${MOST}`;
  // Once a score has been sent for the match, the score decides it.
  const noShows = await sql<Array<Pair & { accused_id: string; reporter_id: string; a_here_at: Date | null; b_here_at: Date | null }>>`
    select ${pair}, s.accused_id, s.reporter_id, m.a_here_at, m.b_here_at from no_show s join (${from}) on m.id = s.match_id
    where m.market_id = ${here} and m.state = 'scheduled' and s.state = 'contested' order by s.reported_at, m.id, s.accused_id limit ${MOST}`;
  const paused = await sql<{ n: number; p: Who; paused_at: Date; missed: number }[]>`
    select ${count}, ${who("p")} as p, p.paused_at, (select count(*)::int from commitment_event c where c.player_id = p.id and c.superseded_at is null and c.outcome = 'no_show' and c.at > ${ago(ctx.policy.commitment.pause.withinDays * DAY)}) as missed
    from player p where p.market_id = ${here} and p.paused_at is not null and p.deleted_at is null order by p.paused_at, p.id limit ${MOST}`;
  const offers = await sql<Array<Pair & { answer_by: Date; levels: [number, number] }>>`
    select ${count}, o.id, o.starts_at, f.name as court, ${who("a")} as a, ${who("b")} as b, o.answer_by, array[a.mu, b.mu] as levels
    from offer o join player a on a.id = o.seeker_id join player b on b.id = o.candidate_id join facility f on f.id = o.facility_id
    where o.market_id = ${here} and o.state = 'queued' and o.answer_by > ${ago(-HOUR)} order by o.answer_by, o.score desc, o.id limit ${MOST}`;
  const late = sql`exists (select from domain_event e where e.player_id = p.id and e.type = 'first_offer_overdue')
    and not exists (select from offer o where o.seeker_id = p.id and ${reached(ctx)}) and not exists (select from match m where p.id in (m.a_id, m.b_id))`;
  const first = await sql<{ n: number; p: Who; since: Date }[]>`
    select ${count}, ${who("p")} as p, a.since from player p join lateral (select min(created_at) as since from availability where player_id = p.id) a on a.since is not null
    where p.market_id = ${here} and p.deleted_at is null and p.paused_at is null and ${late} order by a.since, p.id limit ${MOST}`;
  const none = await sql<{ n: number; p: Who; last: Date | null }[]>`
    select ${count}, ${who("p")} as p, (select max(created_at) from offer o where o.seeker_id = p.id and ${reached(ctx)}) as last from player p
    where p.market_id = ${here} and ${looking(ctx)} and ${nothingThisWeek(ctx)} and not (${late}) order by last nulls first, p.id limit ${MOST}`;
  const courts = await sql<{ n: number; id: string; court: string; field: string; value: string; said: Who[] }[]>`
    select ${count}, min(c.id) as id, f.name as court, c.field, c.value, jsonb_agg(distinct ${who("p")}) as said
    from court_correction c join facility f on f.id = c.facility_id join player p on p.id = c.player_id where f.market_id = ${here} and c.state = 'open' group by f.id, c.field, c.value order by min(c.created_at), 2 limit ${MOST}`;
  const feedback = await sql<{ n: number; id: string; category: FeedbackId; screen: string; about_req_id: string | null; created_at: Date; p: Who }[]>`
    select ${count}, b.id, b.category, b.screen, b.about_req_id, b.created_at, ${who("p")} as p from feedback b join player p on p.id = b.player_id
    where b.market_id = ${here} and b.state = 'open' order by b.created_at, b.id limit ${MOST}`;
  // Only what is still wrong: a job that has worked since is not worth anyone's time. One that never finished was cut off.
  const failed = await sql<{ n: number; job: string; as_of: Date; error: string | null }[]>`
    select ${count}, j.job, r.as_of, r.error from unnest(${jobs().map((j) => j.name)}::text[]) j (job)
      cross join lateral (select as_of, error, finished_at from job_run where job = j.job and market_id = ${here} and (finished_at is not null or as_of < ${ago(10 * MINUTE)}) order by as_of desc, id desc limit 1) r
    where r.error is not null or r.finished_at is null order by j.job`;
  const [clock] = await sql<{ last: Date | null }[]>`select max(r.as_of) as last from unnest(${jobs().map((j) => j.name)}::text[]) j (job)
    cross join lateral (select as_of from job_run where job = j.job and market_id = ${here} order by as_of desc limit 1) r`;
  const stopped = !clock!.last || clock!.last < ago(10 * MINUTE) ? [{ n: 0, id: "clock", title: "The clock has stopped", urgent: true, note: clock!.last ? `Nothing timed has run since ${at(clock!.last)}.` : "Nothing timed has ever run here." }] : [];
  const lost = await sql<{ n: number; id: string; template: Template; params: Record<string, string>; channel: string; error: string | null; created_at: Date; link: string; p: Who | null }[]>`
    select ${count}, d.id, d.template, d.params, d.channel, d.error, d.created_at, d.link, case when p.id is not null then ${who("p")} end as p from notification_delivery d left join player p on p.id = d.player_id
    where d.market_id = ${here} and d.state = 'failed' and d.created_at > ${ago(3 * DAY)} order by d.created_at desc, d.id limit ${MOST}`;

  const place = (m: Pair) => `${at(m.starts_at)}, ${m.court}`;
  const broken = queue("jobs", "Failed jobs", "It tries again by itself. If it's still here in an hour, follow the job runbook.", failed,
    (j) => ({ id: j.job, title: j.job, note: `${j.error ?? "Never finished"}. ${at(j.as_of)}.` }));
  return [
    queue("reports", "Reports", "Read it, talk to them, and close it with what you did.", reports, (r) => ({ id: r.id, title: `${r.a.firstName} reported ${r.b.firstName}`,
      note: `${REPORT_WORDS[r.category]}. Sent ${at(r.created_at)}.`, due: due(r.due_at, now), urgent: r.severity === "page_now", people: [r.a, r.b], matchId: r.match_id })),
    queue("disputes", "Score disputes", "Pick a score, or say nobody can know.", disputes, (m) => ({ id: m.id, title: `${m.a.firstName} and ${m.b.firstName}`, note: place(m),
      due: due(new Date(m.since.getTime() + ctx.policy.disputeDays * DAY), now), people: [m.a, m.b], matchId: m.id,
      versions: m.said.map(({ side, report }) => ({ by: side === 0 ? m.a : m.b, words: scoreSaid(report, [m.a.firstName, m.b.firstName]), score: report })) })),
    queue("no_shows", "No-shows they disagree on", "Decide whether it counts.", noShows, (m) => {
      const [accused, reporter] = m.accused_id === m.a.id ? [m.a, m.b] : [m.b, m.a], came = [m.a_here_at && m.a.firstName, m.b_here_at && m.b.firstName].filter((x) => x !== null);
      return { id: `${m.id}:${accused.id}`, title: `${reporter.firstName} says ${accused.firstName} didn't come`, note: `${accused.firstName} disagrees. ${place(m)}. ${came.length ? `${came.join(" and ")} tapped "I'm here".` : `Nobody tapped "I'm here".`}`, people: [accused, reporter], matchId: m.id };
    }),
    queue("paused", "Paused, waiting for a talk", "Call them, then un-pause them.", paused, (x) => ({ id: x.p.id, title: x.p.firstName, note: `Paused ${at(x.paused_at)}. Missed matches this year: ${x.missed}.`, people: [x.p] })),
    queue("offers", "Offers to release", "Release or reject each one.", offers, (o) => ({ id: o.id, title: `${o.a.firstName} and ${o.b.firstName}`, note: `${place(o)}. Levels ${o.levels.map((x) => x.toFixed(1)).join(" and ")}.`,
      due: due(new Date(o.answer_by.getTime() - HOUR), now), people: [o.a, o.b] })),
    queue("first_offers", "Still waiting for a first Offer", "Make a match for them by hand, or run a pass.", first, (x) => ({ id: x.p.id, title: x.p.firstName, note: `Told us their times ${at(x.since)}.`, due: due(new Date(x.since.getTime() + ctx.policy.firstOfferHours * HOUR), now), people: [x.p] })),
    queue("no_offer", "No Offer this week", "Make a match for them by hand, or run a pass.", none, (x) => ({ id: x.p.id, title: x.p.firstName, note: x.last ? `Last Offer ${at(x.last)}.` : "Never had one.", people: [x.p] })),
    queue("courts", "Court corrections", "Check it, then use it or not.", courts, (c) => ({ id: c.id, title: `${c.court} ${correctionWords(c.field, c.value)}`, note: `Says ${c.said[0]!.firstName}${c.said.length > 1 ? ` and ${c.said.length - 1} more` : ""}.`, people: c.said })),
    queue("feedback", "Something's off", "Look at what they saw, then mark it handled.", feedback, (b) => ({ id: b.id, title: FEEDBACK[b.category], note: `${b.p.firstName} on ${b.screen}, ${at(b.created_at)}.${b.about_req_id ? ` Request ${b.about_req_id}.` : ""}`, people: [b.p] })),
    { ...broken, count: broken.count + stopped.length, items: [...stopped.map(({ n: _, ...x }) => ({ due: null, people: [], matchId: null, ...x })), ...broken.items] },
    queue("messages", "Messages that didn't arrive", "Reach them another way if it matters.", lost, (d) => ({ id: d.id, title: d.p?.firstName ?? "You", note: `"${render(d.template, d.params).title}" didn't go, by ${channelWords(d.channel)}, ${at(d.created_at)}. ${d.error ?? "No reason given"}.`,
      people: d.p ? [d.p] : [], matchId: /^\/match\/([\w-]+)$/.exec(d.link)?.[1] ?? null })),
  ];
}
export const today = async (ctx: OperatorCtx): Promise<{ market: { id: string; name: string }; queues: Queue[] }> =>
  ({ market: { id: ctx.market.id, name: ctx.market.name }, queues: await queues(ctx, ctx.market) });

// What time does ----------------------------------------------------------------------------------
async function disputeDefault(ctx: JobCtx): Promise<number> {
  const old = await ctx.sql<{ id: string }[]>`select m.id from match m where m.market_id = ${ctx.marketId} and m.state = 'disputed'
    and (select max(received_at) from attestation where match_id = m.id) <= ${new Date(ctx.now.getTime() - ctx.policy.disputeDays * DAY)} order by m.id`;
  // Everyone at once and in id order, or two of these could wait on each other's matches.
  await ctx.sql`select 1 from player where id in (select unnest(array[a_id, b_id]) from match where id = any(${old.map((m) => m.id)})) order by id for update`;
  for (const { id } of old) await rule(ctx, { matchId: id, score: null, by: "clock" });
  return old.length;
}

async function digest(ctx: JobCtx, market: Market): Promise<number> {
  const waiting = (await queues(ctx, market)).filter((q) => q.count > 0);
  if (!waiting.length) return 0;
  await notify(ctx, { to: "operator", template: "op_digest", params: { count: waiting.reduce((n, q) => n + q.count, 0), list: `${waiting.map((q) => `${q.title}: ${q.count}`).join(". ")}.` },
    link: "/operator", once: `digest:${market.id}:${isoDay(localNow(ctx.now, market.timezone).today)}` });
  return 1;
}

/** Machinery only. What happened to people, and what was done to them, is never thrown away here. */
async function housekeeping({ sql, now }: JobCtx): Promise<number> {
  const old = (days: number) => new Date(now.getTime() - days * DAY);
  // These tables belong to every Market, and each Market runs this.
  await sql`select pg_advisory_xact_lock(hashtext('housekeeping'))`;
  const gone = [
    // Kept answers can hold private things. A phone may still be sending something it saved two weeks ago.
    await sql`delete from idempotency where at < ${old(45)}`,
    await sql`delete from job_run where as_of < ${old(30)}`,
    // By then an allowance has filled up again, so forgetting it gives nothing away.
    await sql`delete from rate_bucket where at < ${old(7)}`,
    await sql`delete from client_error where at < ${old(30)}`,
    await sql`delete from search where expires_at <= ${now}`,
  ];
  await sql`select ensure_partitions(${now})`;
  return gone.reduce((n, r) => n + r.count, 0);
}

export const opsJobs: Job[] = [
  { name: "dispute_default", every: { atLocalMinute: 4 * 60 }, run: disputeDefault },
  { name: "housekeeping", every: { atLocalMinute: 4 * 60 + 30 }, run: housekeeping },
  { name: "op_digest", every: { atLocalMinute: 8 * 60 }, run: digest },
];
