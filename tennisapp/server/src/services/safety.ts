/** Blocking, reporting, leaving, and taking your data with you. */
import { createHash } from "node:crypto";
import type { When } from "@rally/domain/wire";
import { ulid } from "ulid";
import { spend, type Ctx, type PlayerCtx } from "../capability.js";
import { ROWS_GONE } from "../data-classes.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { notify, render, type Template } from "../notify.js";
import { refuse } from "../refusal.js";
import { whenWords } from "../words.js";
import { endAllBetween } from "./matches.js";
import { lookAgain } from "./offers.js";

const DAY = 86_400_000;
/** Taken in id order everywhere, so two people acting at once wait instead of deadlocking. */
const lock = (ctx: Ctx, ids: string[]) => ctx.sql<{ id: string; deleted_at: Date | null }[]>`select id, deleted_at from player where id in ${ctx.sql(ids)} order by id for update`;

// Blocking ----------------------------------------------------------------------------------------
/** Someone is named by what you share with them, never by an id on its own. */
export type Together = { matchId?: string | undefined; offerId?: string | undefined };
export async function theOther(ctx: PlayerCtx, { matchId = "", offerId = "" }: Together): Promise<string> {
  const [row] = await ctx.sql<{ id: string }[]>`
    select case when a_id = ${ctx.playerId} then b_id else a_id end as id from match where id = ${matchId} and ${ctx.playerId} in (a_id, b_id)
    union all select candidate_id from offer where id = ${offerId} and seeker_id = ${ctx.playerId} and state not in ('queued', 'rejected')`;
  return row?.id ?? refuse("not_found");
}

/** Both directions, for good, and never explained to either. */
export async function block(ctx: PlayerCtx, otherId: string): Promise<void> {
  const { sql, playerId: me, now } = ctx;
  await lock(ctx, [me, otherId]);
  const made = await sql`insert into block ${sql({ blocker_id: me, blocked_id: otherId, at: now })} on conflict do nothing returning 1`;
  if (!made.length) return;
  const gone = await sql<{ seeker_id: string }[]>`update offer set state = 'superseded', decided_at = ${now} where state in ('queued', 'live') and (seeker_id, candidate_id) in ((${me}, ${otherId}), (${otherId}, ${me})) returning seeker_id`;
  for (const o of gone) await lookAgain(ctx, o.seeker_id);
  await endAllBetween(ctx, me, otherId);
  await emit(ctx, "blocked", {});
  await tellIfStarved(ctx, [me, otherId]);
}

/** A match they had already agreed is theirs to keep or call off: ending it for them would tell the other person. */
export type StillOn = { matchId: string } & When | null;
export async function stillOn(ctx: PlayerCtx, otherId: string): Promise<StillOn> {
  const [m] = await ctx.sql<{ id: string; starts_at: Date }[]>`select id, starts_at from match where (a_id, b_id) in ((${ctx.playerId}, ${otherId}), (${otherId}, ${ctx.playerId})) and state = 'scheduled' and starts_at > ${ctx.now} order by starts_at limit 1`;
  return m ? { matchId: m.id, startsAt: m.starts_at.toISOString(), words: whenWords(m.starts_at, ctx.now, ctx.market.timezone) } : null;
}

/** Everyone these Players may never meet, in either direction. */
export async function blockedWith(ctx: Ctx, playerId: string): Promise<Set<string>> {
  const rows = await ctx.sql<{ id: string }[]>`select blocked_id as id from block where blocker_id = ${playerId} union select blocker_id from block where blocked_id = ${playerId}`;
  return new Set(rows.map((r) => r.id));
}

const FEW = 3;
/** A Player who can hardly be matched any more is the Operator's to look after. The Player is never told why. */
async function tellIfStarved(ctx: Ctx, ids: string[]): Promise<void> {
  const starved = await ctx.sql<{ id: string }[]>`
    select me.id from player me where me.id in ${ctx.sql(ids)} and me.deleted_at is null
      and (select count(*) from player p where p.market_id = me.market_id and p.id <> me.id and p.deleted_at is null and p.paused_at is null and p.synthetic = me.synthetic
        and not exists (select from block where (blocker_id, blocked_id) in ((me.id, p.id), (p.id, me.id)))) < ${FEW}
      and not exists (select from domain_event e where e.type = 'starved_by_blocks' and e.player_id = me.id and e.at > ${new Date(ctx.now.getTime() - 7 * DAY)})`;
  for (const { id } of starved) {
    await emit(ctx, "starved_by_blocks", {}, { playerId: id });
    await notify(ctx, { to: "operator", template: "op_starved", params: { player: id }, link: `/operator/player/${id}` });
  }
}

// Reporting ---------------------------------------------------------------------------------------
export type ReportCategory = "in_danger" | "threatened" | "harassed" | "unsafe_play" | "not_who_they_said" | "other";
type Severity = "page_now" | "same_day" | "normal";
const SERIOUS: Severity[] = ["normal", "same_day", "page_now"];
const severityOf = (c: ReportCategory): Severity => (c === "in_danger" || c === "threatened" ? "page_now" : c === "harassed" || c === "not_who_they_said" ? "same_day" : "normal");
const readWithin = (ctx: Ctx, s: Severity) => ({ page_now: 1, same_day: 24, normal: ctx.policy.reportHours })[s];

/** Acts at once, then goes to a person. Telling us again can only make it more serious, never a second report. */
export async function reportPlayer(ctx: PlayerCtx, r: { otherId: string; category: ReportCategory; matchId?: string | null }): Promise<void> {
  const { sql, now, playerId: me } = ctx;
  // Nobody in danger is ever told they have asked too often.
  if (r.category !== "in_danger") await spend(ctx, me, "reports");
  const [met] = await sql`select where exists (select from match where (a_id, b_id) in ((${me}, ${r.otherId}), (${r.otherId}, ${me})))
    or exists (select from offer where seeker_id = ${me} and candidate_id = ${r.otherId} and state not in ('queued', 'rejected'))`;
  if (!met) refuse("not_found");
  await block(ctx, r.otherId);

  const [open] = await sql<{ id: string; severity: Severity }[]>`select id, severity from report where reporter_id = ${me} and accused_id = ${r.otherId} and state = 'open'`;
  let severity = severityOf(r.category);
  const worse = !open || SERIOUS.indexOf(severity) > SERIOUS.indexOf(open.severity);
  if (worse) {
    const id = open?.id ?? ulid(), due_at = new Date(now.getTime() + readWithin(ctx, severity) * 3_600_000);
    if (open) await sql`update report set category = ${r.category}, severity = ${severity}, due_at = least(due_at, ${due_at}) where id = ${id}`;
    else await sql`insert into report ${sql({ id, market_id: ctx.marketId, reporter_id: me, accused_id: r.otherId, match_id: r.matchId ?? null, category: r.category, severity, due_at, created_at: now })}`;
    await notify(ctx, { to: "operator", template: "op_report", params: { severity, category: r.category, report: id }, link: `/operator/report/${id}`, urgent: severity === "page_now" });
  } else severity = open.severity;
  await emit(ctx, "reported", { category: r.category, severity }, { matchId: r.matchId ?? null });
}
export function afterReport(ctx: Ctx, category: ReportCategory): { say: string; call: "911" | null } {
  const danger = category === "in_danger", hours = readWithin(ctx, severityOf(category));
  return { say: `${danger ? "If you're in danger, call 911 now." : "Thanks for telling us."} A person at Rally will read this within ${hours === 1 ? "an hour" : `${hours} hours`}. You won't be matched with them again.`, call: danger ? "911" : null };
}

// Leaving -----------------------------------------------------------------------------------------
export const FORMER = "Former player";

/** Ends what was coming up, erases who they were, and keeps what happened in matches, because half of that is someone else's. */
export async function leave(ctx: PlayerCtx): Promise<void> {
  const { sql, now, me: { id } } = ctx;
  const waiting = async () => (await sql<{ id: string }[]>`select distinct case when a_id = ${id} then b_id else a_id end as id from match where ${id} in (a_id, b_id) and state in ('asked', 'scheduled')`).map((r) => r.id);
  const others = await waiting();
  const locked = await lock(ctx, [id, ...others]);
  if (locked.find((p) => p.id === id)?.deleted_at) return;
  // Someone asked in the instant before the lock. Taking their lock now, out of order, could deadlock.
  if ((await waiting()).some((o) => !others.includes(o))) refuse("unavailable");
  for (const other of others) await endAllBetween(ctx, id, other, true);
  // Offers of them to other people are let go within the minute, and those people looked at again (offers.ts).
  await sql`update offer set state = 'superseded', decided_at = ${now} where state in ('queued', 'live') and seeker_id = ${id}`;
  await erase(ctx);
  await emit(ctx, "account_deleted", {});
}

async function emptyRows(ctx: Ctx, ids: string[], subjects: string[]): Promise<void> {
  for (const { table, whose } of ROWS_GONE) await ctx.sql`delete from ${ctx.sql(table)} where ${ctx.sql(whose)} = any(${ids})`;
  await ctx.sql`delete from block where blocker_id = any(${ids}) or blocked_id = any(${ids})`;
  await ctx.sql`delete from idempotency where actor = any(${subjects})`;
  // One in use belongs to a request that is waiting for us, so waiting for it would never end. The job comes back for it.
  await ctx.sql`delete from rate_bucket where (owner, bucket) in (select owner, bucket from rate_bucket where owner = any(${ids}) for update skip locked)`;
}
async function erase(ctx: PlayerCtx): Promise<void> {
  const { sql, now } = ctx, { id } = ctx.me;
  const [was] = await sql<{ subject: string; first_name: string; email: string | null; phone: string | null }[]>`select auth_subject as subject, first_name, email, phone from player where id = ${id}`;
  const { subject, first_name: name, email, phone } = was!;
  /** Text that has them in it. Names are letters, spaces, hyphens and apostrophes, so they are safe in a pattern. */
  const has = (text: ReturnType<typeof sql>) => sql`(${text} ~ ${`(^|[^[:alpha:]])${name}($|[^[:alpha:]])`} or exists (select from unnest(${sql.array([id, subject, email, phone].filter((x) => x !== null))}::text[]) x where strpos(${text}, x) > 0))`;

  await emptyRows(ctx, [id], [subject]);
  await sql`delete from client_error where about_req_id in (select req_id from domain_event where player_id = ${id} union select req_id from audit_event where actor = ${id})`;
  await sql`update offer set reasons = '[]' where ${id} in (seeker_id, candidate_id)`;
  await sql`update domain_event set props = '{}' where player_id = ${id}`;
  // Joining is recorded against the sign-in, because there was no Player yet.
  await sql`update audit_event set actor = ${id}, props = '{}' where actor in (${id}, ${subject})`;

  // What other people were told about them.
  await sql`
    with shared as (select id, case when a_id = ${id} then b_id else a_id end as who from match where ${id} in (a_id, b_id)
      union all select id, case when seeker_id = ${id} then candidate_id else seeker_id end from offer where ${id} in (seeker_id, candidate_id)),
    told as (select n.id, exists (select from shared where id = l.about) as theirs, exists (select from match where id = l.about) or exists (select from offer where id = l.about) as someones
      from notification_delivery n cross join lateral (select substring(concat_ws(' ', n.link, n.dedupe_key) from '[0-9A-HJKMNP-TV-Z]{26}') as about) l
      where n.player_id in (select who from shared) or (n.player_id is null and n.market_id = ${ctx.marketId}))
    update notification_delivery n set params = (select jsonb_object_agg(k, case when v = to_jsonb(${name}::text) or (k = 'name' and told.theirs) then to_jsonb(${FORMER}::text) else v end) from jsonb_each(n.params) as e(k, v))
    from told where told.id = n.id and n.params <> '{}' and (told.theirs or (not told.someones and exists (select from jsonb_each(n.params) as e(k, v) where v = to_jsonb(${name}::text))))`;
  // Only people in the same Market can have heard of them, and plenty of names are also words.
  await sql`delete from conversation where player_id in (select id from player where market_id = ${ctx.marketId}) and ${has(sql`memory::text`)}`;
  await sql`delete from saved_item where item ->> 'playerId' = ${id}`;
  await sql`delete from idempotency where actor in (select auth_subject from player where market_id = ${ctx.marketId} union select auth_subject from operator where market_id = ${ctx.marketId}) and ${has(sql`body::text`)}`;

  await sql`update player set ${sql({ auth_provider: "gone", auth_subject: `gone:${id}`, first_name: FORMER, email: null, phone: null, phone_verified_at: null, sms_ok: false,
    declared_level: null, years_away: "none", max_travel_minutes: 30, availability_confirmed_at: null, invited_by: null, deleted_at: now })} where id = ${id}`;
  // Someone who also runs a Market still has to be able to sign in.
  await sql`insert into auth_removal select ${subject}, ${ctx.marketId}, ${now} where not exists (select from operator where auth_subject = ${subject}) on conflict do nothing`;
}

/** Stays for as long as a token for a deleted sign-in could still work. It can't be turned back into the sign-in. */
export const removedMark = (subject: string) => `gone:${createHash("sha256").update(subject).digest("hex")}`;
const PER_RUN = 20, LONGEST_TOKEN = 7 * DAY;
/** Something sent from another phone may land just after they left, but not later than a request may run. */
const LANDED = 2 * 60_000;
export const safetyJobs: Job[] = [{
  name: "remove_sign_ins", every: "minute", outside: true,
  async run(ctx, market) {
    const ago = (ms: number) => new Date(ctx.now.getTime() - ms), { accounts } = ctx.deps.providers;
    // Not someone the Operator removed: what they did has to stay readable.
    const left = await ctx.sql<{ id: string }[]>`select id from player where market_id = ${market.id} and auth_provider = 'gone' and deleted_at > ${ago(DAY / 24)}`;
    if (left.length) await emptyRows(ctx, left.map((p) => p.id), []);
    await ctx.sql`delete from auth_removal where market_id = ${market.id} and subject like 'gone:%' and at < ${ago(LONGEST_TOKEN)}`;
    // Held while the provider answers, so someone joining again waits to hear whether their sign-in is still there.
    const { done, late } = await ctx.deps.dbWrite.begin(async (sql) => {
      const waiting = await sql<{ subject: string; at: Date }[]>`select subject, at from auth_removal
        where market_id = ${market.id} and subject not like 'gone:%' and at <= ${ago(LANDED)} order by at limit ${PER_RUN} for update skip locked`;
      if (waiting.length) await emptyRows({ ...ctx, sql }, [], waiting.map((w) => w.subject));
      const asked = await Promise.all(waiting.map(async (w) => ({ ...w, ok: accounts !== null && (await accounts.remove(w.subject)) })));
      const done = asked.filter((w) => w.ok).map((w) => w.subject);
      await sql`update auth_removal r set subject = x.mark, at = ${ctx.now} from unnest(${done}::text[], ${done.map(removedMark)}::text[]) x (subject, mark) where r.subject = x.subject`;
      return { done: done.length, late: asked.filter((w) => !w.ok && w.at < ago(DAY)).length };
    });
    if (late) await notify(ctx, { to: "operator", template: "op_job_failed", params: { job: "remove_sign_ins", error: `${late} people left over a day ago and still have a sign-in` },
      link: "/operator", once: `sign-ins-late:${market.id}:${ctx.now.toISOString().slice(0, 10)}` });
    return done;
  },
}];

// Taking your data with you -----------------------------------------------------------------------
/** What happened to them, in their own events. Other events' details are partly about someone else. */
const MINE_ALONE = ["joined", "availability_saved", "rating_moved", "commitment_changed", "consent_given", "feedback_given"];

export async function exportData(ctx: PlayerCtx): Promise<object> {
  const { sql } = ctx, { id } = ctx.me;
  const them = sql`(select first_name from player where id = case when m.a_id = ${id} then m.b_id else m.a_id end)`;
  const [you] = await sql`
    select p.first_name as "firstName", p.email, p.phone, p.phone_verified_at as "phoneCheckedAt", p.sms_ok as "textsOk", p.auth_provider as "signInWith", p.auth_subject as "signInId", p.adult_at as "saidAdultAt",
      m.name as market, f.name as "homeCourt", p.max_travel_minutes as "maxTravelMinutes", p.band, p.declared_level::float8 as "levelYouSaid", p.years_away as "yearsAway",
      p.mu as rating, p.phi as "ratingUncertainty", p.sigma as "ratingVolatility", p.seed_mu as "startingRating", p.matches_counted as "matchesCounted", p.mark_held as "reliableMark", p.paused_at as "pausedAt",
      p.availability_confirmed_at as "timesConfirmedAt", p.invited_by is not null as "wasInvited", p.created_at as "joinedAt"
    from player p join market m on m.id = p.market_id join facility f on f.id = p.home_facility_id where p.id = ${id}`;
  const [photo] = await sql<{ bytes: Buffer }[]>`select bytes from player_photo where player_id = ${id}`;
  const messages = await sql<{ at: Date; template: Template; params: Record<string, string>; channel: string; state: string; sent_at: Date | null }[]>`
    select created_at as at, template, params, channel, state, sent_at from notification_delivery where player_id = ${id} order by created_at, id`;
  const all = {
    madeAt: ctx.now,
    note: "Everything Rally holds about you. Other people appear by first name only, and reports or blocks someone else may have made are never included, for everyone's safety.",
    you, photo: photo ? `data:image/${photo.bytes[0] === 0xff ? "jpeg" : "webp"};base64,${photo.bytes.toString("base64")}` : null,
    agreements: await sql`select kind, version, agreed, at from consent where player_id = ${id} order by at`,
    times: await sql`select weekday, on_date::text as date, from_minute as "from", to_minute as "to", strength, created_at as at from availability where player_id = ${id} order by weekday, on_date, from_minute`,
    lookingFor: await sql`select windows, created_at as at, expires_at as until from search where player_id = ${id}`,
    offers: await sql`select c.first_name as "with", o.starts_at as "startsAt", f.name as court, o.reasons, o.state, o.decline_reason as "whyNot", o.created_at as at
      from offer o join player c on c.id = o.candidate_id join facility f on f.id = o.facility_id where o.seeker_id = ${id} and o.state not in ('queued', 'rejected') order by o.created_at`,
    matches: await sql`
      select ${them} as "with", m.starts_at as "startsAt", m.minutes, f.name as court, m.kind, m.state, m.a_id = ${id} as "youAsked",
        case when m.a_id = ${id} then m.a_confirmed_at else m.b_confirmed_at end as "youConfirmedAt", case when m.a_id = ${id} then m.a_here_at else m.b_here_at end as "youArrivedAt",
        case when m.cancelled_by = me.side then m.cancel_reason end as "whyYouCancelled", m.result, me.side as "yourSide", t.report as "scoreYouSent", t.feel as "howItFelt", t.received_at as "scoreSentAt", m.created_at as at
      from match m join facility f on f.id = m.facility_id cross join lateral (select case when m.a_id = ${id} then 0 else 1 end as side) me
      left join attestation t on t.match_id = m.id and t.player_id = ${id} where ${id} in (m.a_id, m.b_id) order by m.starts_at`,
    newTimesYouAskedFor: await sql`select starts_at as "startsAt", state, created_at as at from reschedule where by_id = ${id} order by created_at`,
    showingUp: await sql`select ${them} as "with", m.starts_at as "matchAt", c.outcome, c.notice_hours as "noticeHours", c.at, c.superseded_at as "correctedAt"
      from commitment_event c join match m on m.id = c.match_id where c.player_id = ${id} order by c.at`,
    missedMatchReports: await sql`select m.starts_at as "matchAt", n.reported_at as at, n.state from no_show n join match m on m.id = n.match_id where n.accused_id = ${id} order by n.reported_at`,
    levelHistory: await sql`select period::text, mu as rating, phi as uncertainty, sigma as volatility, matches_counted as "matchesCounted" from rating_snapshot where player_id = ${id} order by period, at`,
    youBlocked: await sql`select p.first_name as "who", b.at from block b join player p on p.id = b.blocked_id where b.blocker_id = ${id} order by b.at`,
    youReported: await sql`select p.first_name as "who", r.category, r.state, r.created_at as at from report r join player p on p.id = r.accused_id where r.reporter_id = ${id} order by r.created_at`,
    invites: await sql`select code, created_at as at from invite where player_id = ${id} order by created_at`,
    waitingForYou: await sql`select pool as "peopleNearby", at from hold where player_id = ${id}`,
    conversation: await sql`select turn, driving, at from conversation where player_id = ${id}`,
    savedWhileDriving: await sql`select item - 'playerId' as item, at from saved_item where player_id = ${id} order by at`,
    messages: messages.map((m) => ({ at: m.at, ...render(m.template, m.params), by: m.channel, state: m.state, sentAt: m.sent_at })),
    notificationsGoTo: await sql`select endpoint, created_at as at, gone_at as "stoppedAt" from push_subscription where player_id = ${id}`,
    feedback: await sql`select category, screen, state, created_at as at from feedback where player_id = ${id} order by created_at`,
    courtCorrections: await sql`select f.name as court, c.field, c.value, c.state, c.created_at as at from court_correction c join facility f on f.id = c.facility_id where c.player_id = ${id} order by c.created_at`,
    problems: await sql`select message, screen, build, at from client_error where about_req_id in (select req_id from domain_event where player_id = ${id}) order by at`,
    timeWeSpentHelping: await sql`select cause, seconds, at from support_minutes where player_id = ${id} order by at`,
    activity: await sql`select at, type as what, case when type in ${sql(MINE_ALONE)} then props end as details from domain_event where player_id = ${id} and type <> 'starved_by_blocks' order by at, id`,
  };
  // Reading changes nothing, but that somebody took a copy is worth remembering.
  await emit({ ...ctx, sql: ctx.deps.dbWrite }, "data_exported", {});
  return all;
}
