/** A match from the ask to the court: asked, scheduled, confirmed by both, played, or called off. */
import { createHash } from "node:crypto";
import { contiguous, dayOf, minuteOf, slots } from "@rally/domain/availability";
import type { Commitment } from "@rally/domain/commitment";
import { daylight } from "@rally/domain/daylight";
import { driveMinutes } from "@rally/domain/matcher";
import { sayLevel, standingLabel, upper } from "@rally/domain/voice/speech";
import type { MatchAction, MatchList, MatchStatus, Ticket, TimesThatWork, When } from "@rally/domain/wire";
import { instantToSlot, localNow, slotToInstant, toInstant } from "@rally/domain/zone";
import type { PendingQuery, Row } from "postgres";
import { ulid } from "ulid";
import { market, spend, type Ctx, type Market, type PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { notify, type Template } from "../notify.js";
import type { Policy } from "../policy.js";
import { refuse, type RefusalCode } from "../refusal.js";
import { clock, whenWords } from "../words.js";
import { freeOf } from "./availability.js";
import { commitmentOf, recordOutcome } from "./commitment.js";
import { lookAgain, settleOffer } from "./offers.js";
import { blockedWith } from "./safety.js";

export type Side = 0 | 1;
export type MatchRow = {
  id: string; market_id: string; a_id: string; b_id: string; facility_id: string; starts_at: Date; minutes: number; kind: "match" | "hit"; source: string;
  offer_id: string | null; state: "asked" | "declined" | "expired" | "scheduled" | "awaiting_countersign" | "disputed" | "confirmed" | "cancelled"; answer_by: Date;
  a_confirmed_at: Date | null; b_confirmed_at: Date | null; a_here_at: Date | null; b_here_at: Date | null; cancelled_by: Side | null; cancel_reason: string | null; closed_at: Date | null;
  result: unknown; resolution: string | null; rating_weight: number | null; rated_period: string | null; origin_req_id: string; created_at: Date;
};
export type CancelReason = "cant_make_it" | "rain" | "court_closed" | "injury" | "felt_unsafe";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Time to say yes, change and get there; and the gap we leave between two matches. */
const GET_READY = HOUR, BETWEEN = HOUR;
const FURTHEST = 21 * DAY, SHORTEST_ANSWER = 30 * MINUTE;
const LATE_MESSAGES = 3;
const HERE_FROM = HOUR, NO_SHOW_FROM = 20 * MINUTE, NO_SHOW_UNTIL = 48 * HOUR, LAST_MOVE = 12 * HOUR;
const RAIN_AHEAD = 12 * HOUR, RAIN_EVERY_MINUTES = 10, RAIN_PERCENT = 60;

// Locks -------------------------------------------------------------------------------------------
/** Everyone in id order, always before any match, so two changes can never wait on each other. */
const lockPlayers = (ctx: Ctx, ids: string[]) => ctx.sql<{ id: string; paused_at: Date | null; deleted_at: Date | null; mu: number }[]>`select id, paused_at, deleted_at, mu from player where id = any(${ids}) order by id for update`;

/** Locks both people (in id order) and the match, and says which side the Player is. Refuses `not_found` for anyone else's match. */
export async function lockMatch(ctx: PlayerCtx, matchId: string): Promise<{ match: MatchRow; side: Side; themId: string }> {
  const [who] = await ctx.sql<{ a_id: string; b_id: string }[]>`select a_id, b_id from match where id = ${matchId} and ${ctx.playerId} in (a_id, b_id)`;
  if (!who) refuse("not_found");
  // They may have left on another phone while this waited.
  if ((await lockPlayers(ctx, [who.a_id, who.b_id])).some((p) => p.id === ctx.playerId && p.deleted_at)) refuse("not_joined");
  const [match] = await ctx.sql<MatchRow[]>`select * from match where id = ${matchId} for update`;
  const side: Side = match!.a_id === ctx.playerId ? 0 : 1;
  return { match: match!, side, themId: side === 0 ? who.b_id : who.a_id };
}

type Named = MatchRow & { a_name: string; b_name: string };
/** For jobs: the matches in this state, locked the same way and looked at again once locked. */
async function lockWhere(ctx: Ctx & { marketId: string }, where: () => PendingQuery<Row[]>): Promise<Named[]> {
  const found = await ctx.sql<{ id: string; a_id: string; b_id: string }[]>`select m.id, m.a_id, m.b_id from match m where m.market_id = ${ctx.marketId} and ${where()}`;
  if (!found.length) return [];
  await lockPlayers(ctx, found.flatMap((m) => [m.a_id, m.b_id]));
  return ctx.sql<Named[]>`select m.*, a.first_name as a_name, b.first_name as b_name from match m join player a on a.id = m.a_id join player b on b.id = m.b_id
    where m.id = any(${found.map((m) => m.id)}) and ${where()} order by m.id for update of m`;
}

// Time and place ----------------------------------------------------------------------------------
/** The evening before: when confirming opens, when we remind, and the deadline. */
function evening(policy: Policy, tz: string, start: Date) {
  const at = (minute: number) => toInstant(localNow(start, tz).today - 1, minute, tz).getTime();
  const remind = at(policy.confirmReminderMinute);
  // A 9 pm match is less than a day away only after the deadline, so the reminder opens it too.
  return { opens: Math.min(start.getTime() - DAY, remind), remind, by: at(policy.confirmByMinute) };
}
const answerBy = (ctx: Ctx, start: number) => {
  const now = ctx.now.getTime();
  return new Date(Math.max(now + SHORTEST_ANSWER, Math.min(now + ctx.policy.askHours * HOUR, start - ctx.policy.answerLeadHours * HOUR)));
};
type Place = { id: string; name: string; meet_at: string; has_lights: boolean; lat: number; lon: number };
function lit(f: Place, start: Date, minutes: number, tz: string): boolean {
  if (f.has_lights) return true;
  const { today, minute } = localNow(start, tz), { lightAtMinute, darkAtMinute } = daylight(f.lat, f.lon, today, tz);
  return minute >= lightAtMinute && minute + minutes <= darkAtMinute;
}
async function checkPlayable(ctx: PlayerCtx, facilityId: string, start: Date, minutes: number): Promise<void> {
  const ahead = start.getTime() - ctx.now.getTime(), tz = ctx.market.timezone;
  const [f] = await ctx.sql<Place[]>`select id, name, meet_at, has_lights, lat, lon from facility where id = ${facilityId} and market_id = ${ctx.marketId} and active`;
  if (!f || ahead < GET_READY || ahead > FURTHEST || start.getTime() % MINUTE !== 0 || localNow(start, tz).minute % 30 !== 0 || !lit(f, start, minutes, tz)) refuse("time_gone");
}
const overlapping = (ctx: Ctx, start: Date, minutes: number) =>
  ctx.sql`m.starts_at < ${new Date(start.getTime() + minutes * MINUTE + BETWEEN)} and m.starts_at + make_interval(mins => m.minutes) > ${new Date(start.getTime() - BETWEEN)}`;

/** Whether they can be matched with me at all. Why not is never said. */
async function reachable(ctx: PlayerCtx, themId: string): Promise<boolean> {
  const [them] = await ctx.sql`select 1 from player where id = ${themId} and market_id = ${ctx.marketId} and paused_at is null and deleted_at is null`;
  return them !== undefined && !(await blockedWith(ctx, ctx.playerId)).has(themId);
}
async function checkBothFree(ctx: PlayerCtx, themId: string, start: Date, minutes: number, exceptId: string | null = null): Promise<void> {
  const [busy] = await ctx.sql<{ me: boolean; them: boolean }[]>`
    select coalesce(bool_or(${ctx.playerId} in (m.a_id, m.b_id)), false) as me, coalesce(bool_or(${themId} in (m.a_id, m.b_id)), false) as them
    from match m where m.state = 'scheduled' and m.id is distinct from ${exceptId} and (m.a_id in (${ctx.playerId}, ${themId}) or m.b_id in (${ctx.playerId}, ${themId})) and ${overlapping(ctx, start, minutes)}`;
  if (busy!.me) refuse("busy_then");
  if (busy!.them || !(await reachable(ctx, themId))) refuse("time_gone");
}
/** Either person's other open asks around a time they have just agreed to. They end quietly. */
async function dropClashes(ctx: Ctx, ids: string[], start: Date, minutes: number): Promise<void> {
  const gone = await ctx.sql<{ id: string; a_id: string }[]>`update match m set state = 'expired', closed_at = ${ctx.now}
    where m.state = 'asked' and (m.a_id = any(${ids}) or m.b_id = any(${ids})) and ${overlapping(ctx, start, minutes)} returning m.id, m.a_id`;
  for (const m of gone) await emit(ctx, "ask_expired", {}, { playerId: m.a_id, matchId: m.id });
}

// What I see, and what I may do -------------------------------------------------------------------
type NoShow = "open" | "contested" | "counted" | "dropped" | null;
/** A match from one Player's side, with everything the rules below need. */
type Seen = MatchRow & {
  side: Side; them_id: string; them_name: string; them_mu: number; them_phone: string | null; them_photo: boolean; my_photo: boolean;
  f_name: string; f_meet: string; f_active: boolean;
  move_id: string | null; move_by: string | null; move_to: Date | null; move_answer_by: Date | null;
  went_silent: boolean; my_no_show: NoShow; my_no_show_at: Date | null; their_no_show: NoShow; i_scored: boolean;
};
const seen = (ctx: PlayerCtx, where: PendingQuery<Row[]>) => ctx.sql<Seen[]>`
  select m.*, (case when m.a_id = ${ctx.playerId} then 0 else 1 end)::int as side, t.id as them_id, t.first_name as them_name, t.mu as them_mu, t.phone as them_phone,
    exists (select from player_photo where player_id = t.id) and m.state not in ('declined', 'expired', 'cancelled')
      and not exists (select from block where (blocker_id, blocked_id) in ((${ctx.playerId}, t.id), (t.id, ${ctx.playerId}))) as them_photo, exists (select from player_photo where player_id = ${ctx.playerId}) as my_photo,
    f.name as f_name, f.meet_at as f_meet, f.active as f_active, r.id as move_id, r.by_id as move_by, r.starts_at as move_to, r.answer_by as move_answer_by,
    mine.state as my_no_show, mine.counts_at as my_no_show_at, theirs.state as their_no_show,
    exists (select from attestation where match_id = m.id and player_id = ${ctx.playerId}) as i_scored,
    exists (select from commitment_event where match_id = m.id and player_id = ${ctx.playerId} and superseded_at is null and outcome = 'went_silent') as went_silent
  from match m join player t on t.id = case when m.a_id = ${ctx.playerId} then m.b_id else m.a_id end join facility f on f.id = m.facility_id
    left join reschedule r on r.match_id = m.id and r.state = 'open' and r.answer_by > ${ctx.now}
    left join no_show mine on mine.match_id = m.id and mine.accused_id = ${ctx.playerId}
    left join no_show theirs on theirs.match_id = m.id and theirs.accused_id = t.id
  where ${ctx.playerId} in (m.a_id, m.b_id) and ${where}`;

const both = (s: MatchRow) => s.a_confirmed_at !== null && s.b_confirmed_at !== null;
const mine = (s: Seen, what: "confirmed" | "here") => s[`${s.side === 0 ? "a" : "b"}_${what}_at`] !== null;
const theirs = (s: Seen, what: "confirmed" | "here") => s[`${s.side === 0 ? "b" : "a"}_${what}_at`] !== null;
const never = (s: MatchRow) => ["asked", "declined", "expired"].includes(s.state) || s.cancel_reason === "withdrawn";

/** Why not, or null if they may. The buttons on the screen and every change below ask this one question. */
function whyNot(ctx: PlayerCtx, s: Seen, action: MatchAction): RefusalCode | null {
  const now = ctx.now.getTime(), start = s.starts_at.getTime(), end = start + s.minutes * MINUTE, tz = ctx.market.timezone;
  const off: RefusalCode | null = s.state === "scheduled" ? null : s.state === "asked" ? "not_yet" : "already_done";
  switch (action) {
    case "accept": case "decline":
      if (s.side === 0) return "not_your_turn";
      if (s.state === "asked" || s.state === "expired") return now >= s.answer_by.getTime() ? "too_late" : s.state === "expired" ? "time_gone" : null;
      return s.cancel_reason === "withdrawn" ? "time_gone" : "already_done";
    case "confirm": {
      const { opens, by } = evening(ctx.policy, tz, s.starts_at);
      if (s.cancel_reason === "unconfirmed") return "too_late";
      return off ?? (mine(s, "confirmed") ? "already_done" : now >= by ? "too_late" : now < opens ? "not_yet" : s.my_photo ? null : "photo_first");
    }
    case "add_photo": return whyNot(ctx, s, "confirm") === "photo_first" ? null : "already_done";
    case "cancel": return s.state === "asked" ? (s.side === 0 ? null : "not_your_turn") : off ?? (now >= start ? "too_late" : null);
    case "late": case "move_court": return off ?? (now >= end ? "too_late" : now < start && localNow(ctx.now, tz).today !== localNow(s.starts_at, tz).today ? "not_yet" : null);
    case "here": return off ?? (mine(s, "here") ? "already_done" : now >= end ? "too_late" : now < start - HERE_FROM ? "not_yet" : null);
    case "propose_time":
      if (!ctx.policy.flags.reschedule) return "unavailable";
      return off ?? (now > start - LAST_MOVE ? "too_late" : s.move_by === ctx.playerId ? "not_your_turn" : null);
    case "accept_time": case "decline_time": return off ?? (s.move_id === null ? "already_done" : s.move_by === ctx.playerId ? "not_your_turn" : null);
    case "report_score": return s.kind === "hit" ? "no_score_needed" : s.state === "awaiting_countersign" ? (s.i_scored ? "not_your_turn" : null) : off ?? (now < start ? "not_yet" : null);
    case "no_show": return off ?? (s.their_no_show ? "already_done" : now < start + NO_SHOW_FROM ? "not_yet" : now > start + NO_SHOW_UNTIL ? "too_late" : null);
    case "contest": return s.my_no_show === null ? "not_found" : s.my_no_show !== "open" ? "already_done" : now >= s.my_no_show_at!.getTime() ? "too_late" : null;
    // Not after they've told us it didn't feel safe.
    case "play_again": return never(s) || s.state === "scheduled" || (s.cancel_reason === "felt_unsafe" && s.cancelled_by === s.side) ? "not_yet" : null;
    case "find_another": return ["declined", "expired", "cancelled"].includes(s.state) ? null : "not_yet";
    case "report_player": return null;
  }
}
const ACTIONS: MatchAction[] = ["accept", "decline", "contest", "confirm", "add_photo", "accept_time", "decline_time", "here", "report_score", "late", "move_court", "propose_time", "no_show", "cancel", "play_again", "find_another", "report_player"];

/** Locks the match and refuses unless this may be done to it now. */
async function begin(ctx: PlayerCtx, matchId: string, action: MatchAction): Promise<Seen> {
  await lockMatch(ctx, matchId);
  const [s] = await seen(ctx, ctx.sql`m.id = ${matchId}`);
  const no = whyNot(ctx, s!, action);
  return no ? refuse(no) : s!;
}

function statusOf(ctx: PlayerCtx, s: Seen): MatchStatus {
  const now = ctx.now.getTime();
  switch (s.state) {
    case "asked": return now >= s.answer_by.getTime() ? "no_answer" : s.side === 1 ? "waiting_on_me" : "waiting_on_them";
    case "expired": return "no_answer";
    case "declined": return "declined";
    case "awaiting_countersign": return "awaiting_agreement";
    case "disputed": return "score_disputed";
    case "confirmed": return "settled";
    case "cancelled": return s.cancel_reason === "withdrawn" ? "withdrawn" : s.cancel_reason === "unconfirmed" ? "released" : s.cancel_reason ? "cancelled" : "not_played";
    case "scheduled":
      if (s.my_no_show === "open") return "did_you_miss_it";
      if (s.my_no_show || s.their_no_show) return "under_review";
      return now >= s.starts_at.getTime() + s.minutes * MINUTE ? "awaiting_score" : both(s) ? "confirmed" : "on";
  }
}
function wordsFor(ctx: PlayerCtx, s: Seen, status: MatchStatus): { headline: string; note: string | null } {
  const n = s.them_name, say = (at: Date | number) => whenWords(new Date(at), ctx.now, ctx.market.timezone), asker = s.side === 0;
  switch (status) {
    case "waiting_on_me": return { headline: `${n} wants to play`, note: `Answer by ${say(s.answer_by)}. Saying no is free.` };
    case "waiting_on_them": return { headline: `Waiting for ${n}`, note: `They have until ${say(s.answer_by)} to answer.` };
    case "on": return { headline: `You're on with ${n}`, note: mine(s, "confirmed") ? `You've confirmed. Waiting for ${n}.` : `Confirm by ${say(evening(ctx.policy, ctx.market.timezone, s.starts_at).by)}, or the match is released.` };
    case "confirmed": return { headline: `It's on with ${n}`, note: "You've both confirmed. You can see each other's number now." };
    case "awaiting_score": return { headline: `How did it go with ${n}?`, note: s.kind === "hit" ? "Just a hit, so there's no score to send." : null };
    case "awaiting_agreement": return { headline: `You played ${n}`, note: s.i_scored ? `Waiting for ${n} to agree the score.` : `${n} sent the score. Is it right?` };
    case "score_disputed": return { headline: "Your scores don't match", note: "A person will look. You don't need to do anything." };
    case "settled": return { headline: `You played ${n}`, note: null };
    case "did_you_miss_it": return { headline: "Did you miss this one?", note: `${n} says you weren't there. If that's wrong, tell us by ${say(s.my_no_show_at!)}.` };
    case "under_review": return { headline: "We're checking what happened", note: "You don't need to do anything." };
    case "declined": return asker ? { headline: `${n} can't make it`, note: "Want me to find someone else?" } : { headline: "You said no", note: "That's fine. It doesn't count against you." };
    case "no_answer": return asker ? { headline: `No answer from ${n}`, note: "Want me to find someone else?" } : { headline: "This one has gone", note: "Nothing you did." };
    case "withdrawn": return asker ? { headline: "You took this back", note: null } : { headline: "This one has gone", note: `${n} had to take it back. Nothing you did.` };
    case "released": return s.went_silent ? { headline: "Your match was released", note: "You didn't confirm in time. Cancelling is always better than silence." } : { headline: "Your match is off", note: `${n} didn't confirm. Nothing you did.` };
    case "cancelled": {
      const byMe = s.cancelled_by === s.side, weather = s.cancel_reason === "rain" ? "Rain. " : s.cancel_reason === "court_closed" ? "The court was closed. " : "";
      if (byMe) return { headline: "You called it off", note: s.cancel_reason === "felt_unsafe" ? `You can report what happened. ${n} won't be told.` : s.cancel_reason === "cant_make_it" ? null : `${weather}It doesn't count against you.` };
      return { headline: s.cancel_reason === "left" ? "Your match is off" : `${n} had to cancel`, note: `${weather}Nothing you did.` };
    }
    case "not_played": return s.my_no_show === "counted" ? { headline: "You missed this one", note: "Only you can see this." } : { headline: "This one didn't happen", note: "It doesn't count against you." };
  }
}

const dateOf = (at: Date, timeZone: string): Ticket["date"] => {
  const part = (o: Intl.DateTimeFormatOptions) => at.toLocaleDateString("en-US", { ...o, timeZone });
  return { weekday: part({ weekday: "short" }), day: part({ day: "numeric" }), month: part({ month: "short" }), clock: clock(localNow(at, timeZone).minute) };
};
const MISS: Record<number, string> = { 0: "Free", 0.5: "Half a miss", 0.75: "Three quarters of a miss", 1: "One miss" };
function costOfCancelling(ctx: PlayerCtx, s: Seen): Ticket["cancelling"] {
  if (whyNot(ctx, s, s.side === 1 && s.state === "asked" ? "decline" : "cancel")) return null;
  const notice = (s.starts_at.getTime() - ctx.now.getTime()) / HOUR, hours = (n: number) => `${n} hour${n === 1 ? "" : "s"}`;
  const rungs = [...ctx.policy.commitment.ladder].sort((x, y) => y.underHours - x.underHours);
  const steps = [{ from: rungs[0]?.underHours ?? 0, to: Infinity, miss: 0 }, ...rungs.map((r, i) => ({ from: rungs[i + 1]?.underHours ?? 0, to: r.underHours, miss: r.miss }))];
  const ladder = steps.map((x) => ({
    notice: x.to === Infinity ? `${hours(x.from)} or more before` : x.from === 0 ? `In the last ${x.to === 1 ? "hour" : hours(x.to)}` : `${x.from} to ${hours(x.to)} before`,
    counts: MISS[x.miss] ?? `${x.miss} of a miss`, now: notice >= x.from && notice < x.to,
  }));
  const at = ladder.find((x) => x.now)!.counts;
  const now = s.state === "asked" ? (s.side === 0 ? "Taking this back is free." : "Saying no is free.") : at === "Free" ? "Calling it off now is free." : `Calling it off now counts as ${at.toLowerCase()}.`;
  return { ladder, now, alwaysFree: "Rain, a closed court, an injury or feeling unsafe never counts." };
}

function toTicket(ctx: PlayerCtx, s: Seen, them: Commitment): Ticket {
  const when = (at: Date | number): When => ({ startsAt: new Date(at).toISOString(), words: whenWords(new Date(at), ctx.now, ctx.market.timezone) });
  const status = statusOf(ctx, s), eve = evening(ctx.policy, ctx.market.timezone, s.starts_at), on = status === "on" || status === "confirmed";
  return {
    id: s.id, status, kind: s.kind, ...wordsFor(ctx, s, status),
    opponent: { firstName: s.them_name, standing: standingLabel(them),
      reliable: them.standing === "reliable", level: upper(sayLevel(s.them_mu - ctx.me.mu)), photo: s.them_photo ? `/v1/photos/${s.them_id}` : null },
    when: when(s.starts_at), date: dateOf(s.starts_at, ctx.market.timezone), minutes: s.minutes, court: { id: s.facility_id, name: s.f_name, meetAt: s.f_meet },
    balls: s.side === 0 ? "You bring the balls." : `${s.them_name} brings the balls.`,
    etiquette: "Come five minutes early. Whoever gets there first finds a court.",
    answerBy: status === "waiting_on_me" || status === "waiting_on_them" ? when(s.answer_by) : null,
    confirm: on ? { opens: when(eve.opens), by: when(eve.by), mine: mine(s, "confirmed"), theirs: theirs(s, "confirmed") } : null,
    here: { mine: mine(s, "here"), theirs: theirs(s, "here") },
    phone: status === "confirmed" ? s.them_phone : null,
    cancelling: costOfCancelling(ctx, s),
    newTime: on && s.move_id ? { ...when(s.move_to!), mine: s.move_by === ctx.playerId, answerBy: when(s.move_answer_by!) } : null,
    actions: ACTIONS.filter((x) => whyNot(ctx, s, x) === null),
  };
}
async function tickets(ctx: PlayerCtx, rows: Seen[]): Promise<Ticket[]> {
  const records = await commitmentOf(ctx, rows.map((s) => s.them_id));
  return rows.map((s) => toTicket(ctx, s, records.get(s.them_id)!));
}
export async function ticket(ctx: PlayerCtx, matchId: string): Promise<Ticket> {
  const [t] = await tickets(ctx, await seen(ctx, ctx.sql`m.id = ${matchId}`));
  return t ?? refuse("not_found");
}

const GROUP: Record<MatchStatus, keyof MatchList> = {
  waiting_on_me: "waitingOnMe", did_you_miss_it: "waitingOnMe", waiting_on_them: "waitingOnThem", on: "upcoming", confirmed: "upcoming",
  awaiting_score: "awaitingScore", awaiting_agreement: "awaitingScore", score_disputed: "recent", settled: "recent", under_review: "recent",
  declined: "recent", no_answer: "recent", withdrawn: "recent", cancelled: "recent", released: "recent", not_played: "recent",
};
export async function list(ctx: PlayerCtx): Promise<MatchList> {
  const since = new Date(ctx.now.getTime() - ctx.policy.disputeDays * DAY);
  const all = await tickets(ctx, await seen(ctx, ctx.sql`(m.starts_at > ${since} or m.closed_at > ${since}) order by m.starts_at, m.id`));
  const out: MatchList = { waitingOnMe: [], waitingOnThem: [], upcoming: [], awaitingScore: [], recent: [] };
  for (const t of all) out[GROUP[t.status]].push(t);
  return { ...out, recent: out.recent.reverse().slice(0, 10) };
}

/** Can't wait for morning: by then "tomorrow" would be wrong, or the match over. */
const soon = (ctx: Ctx, tz: string, start: Date) => localNow(start, tz).today - localNow(ctx.now, tz).today <= 1;

// Asking and answering ----------------------------------------------------------------------------
export async function ask(ctx: PlayerCtx, a: { playerId: string; startsAt: Date; facilityId: string; source: "talk" | "offer" | "rematch"; kind?: "match" | "hit" }): Promise<{ matchId: string }> {
  const { playerId: them, startsAt: start } = a, minutes = ctx.policy.matchMinutes;
  if (them === ctx.playerId) refuse("not_found");
  const people = await lockPlayers(ctx, [ctx.playerId, them]), my = people.find((p) => p.id === ctx.playerId)!;
  if (my.deleted_at) refuse("not_joined");
  if (my.paused_at) refuse("paused");
  const [already] = await ctx.sql`select 1 from match where state = 'asked' and answer_by > ${ctx.now} and (a_id, b_id) in ((${ctx.playerId}, ${them}), (${them}, ${ctx.playerId}))`;
  if (already) refuse("already_done");
  await checkPlayable(ctx, a.facilityId, start, minutes);
  await checkBothFree(ctx, them, start, minutes);
  await spend(ctx, ctx.playerId, "asks");

  const id = ulid(), sampled = createHash("sha256").update(id).digest().readUInt32BE(0) % ctx.market.review_one_in === 0;
  const offerId = await settleOffer(ctx, ctx.playerId, them, "accepted");
  await ctx.sql`insert into match ${ctx.sql({ id, market_id: ctx.marketId, a_id: ctx.playerId, b_id: them, facility_id: a.facilityId, starts_at: start, minutes, kind: a.kind ?? "match",
    source: a.source, offer_id: offerId, state: "asked", answer_by: answerBy(ctx, start.getTime()), sampled, origin_req_id: ctx.reqId, created_at: ctx.now })}`;
  const places = await ctx.sql<Place[]>`select id, name, lat, lon from facility where id in (${a.facilityId}, ${ctx.me.home_facility_id})`;
  const place = (at: string) => places.find((f) => f.id === at)!;
  await emit(ctx, "asked", { source: a.source, level_gap: people.find((p) => p.id === them)!.mu - my.mu, travel_minutes: driveMinutes(place(ctx.me.home_facility_id), place(a.facilityId)), sampled }, { matchId: id, offerId });
  await notify(ctx, { to: them, template: "asked_to_play", params: { name: ctx.me.first_name, when: whenWords(start, ctx.now, ctx.market.timezone), court: place(a.facilityId).name }, link: `/match/${id}`, urgent: soon(ctx, ctx.market.timezone, start) });
  return { matchId: id };
}
/** The rematch tap: the same two people, at the same court unless they say another. */
export async function askAgain(ctx: PlayerCtx, a: { id: string; startsAt: Date; facilityId: string | null; kind: "match" | "hit" }): Promise<{ matchId: string }> {
  const [s] = await seen(ctx, ctx.sql`m.id = ${a.id}`);
  if (!s) refuse("not_found");
  const no = whyNot(ctx, s, "play_again");
  if (no) refuse(no);
  await emit(ctx, "rematch_intent", {}, { matchId: s.id });
  return ask(ctx, { playerId: s.them_id, startsAt: a.startsAt, facilityId: a.facilityId ?? s.facility_id, source: "rematch", kind: a.kind });
}

const tellOf = (ctx: PlayerCtx, s: Seen, start = s.starts_at) => ({ name: ctx.me.first_name, when: whenWords(start, ctx.now, ctx.market.timezone), court: s.f_name });
/** Agreed after we would have reminded them: there is no evening left to ask, so agreeing is confirming. */
const confirmsAtOnce = (ctx: PlayerCtx, start: Date) => (ctx.now.getTime() >= evening(ctx.policy, ctx.market.timezone, start).remind ? ctx.now : null);
async function tellBothConfirmed(ctx: PlayerCtx, s: Seen, start = s.starts_at): Promise<void> {
  const it = tellOf(ctx, s, start), link = `/match/${s.id}`;
  await notify(ctx, { to: s.them_id, template: "both_confirmed", params: it, link, urgent: true });
  await notify(ctx, { to: ctx.playerId, template: "both_confirmed", params: { ...it, name: s.them_name }, link, urgent: true });
}

export async function accept(ctx: PlayerCtx, matchId: string): Promise<void> {
  const s = await begin(ctx, matchId, "accept");
  const [my] = await ctx.sql<{ paused: boolean }[]>`select paused_at is not null as paused from player where id = ${ctx.playerId}`;
  if (my!.paused) refuse("paused");
  if (!s.f_active) refuse("time_gone");
  await checkBothFree(ctx, s.them_id, s.starts_at, s.minutes);
  const sure = confirmsAtOnce(ctx, s.starts_at);
  await ctx.sql`update match set state = 'scheduled', a_confirmed_at = ${sure}, b_confirmed_at = ${sure} where id = ${s.id}`;
  await dropClashes(ctx, [ctx.playerId, s.them_id], s.starts_at, s.minutes);
  await emit(ctx, "ask_accepted", { hours_waited: (ctx.now.getTime() - s.created_at.getTime()) / HOUR }, { matchId: s.id });
  if (sure) await tellBothConfirmed(ctx, s);
  else await notify(ctx, { to: s.them_id, template: "ask_accepted", params: tellOf(ctx, s), link: `/match/${s.id}`, urgent: soon(ctx, ctx.market.timezone, s.starts_at) });
}
export async function decline(ctx: PlayerCtx, matchId: string): Promise<void> {
  const s = await begin(ctx, matchId, "decline");
  await ctx.sql`update match set state = 'declined', closed_at = ${ctx.now} where id = ${s.id}`;
  await emit(ctx, "ask_declined", {}, { matchId: s.id });
  await notify(ctx, { to: s.them_id, template: "ask_declined", params: { name: ctx.me.first_name }, link: `/match/${s.id}` });
}
export async function confirm(ctx: PlayerCtx, matchId: string): Promise<void> {
  const s = await begin(ctx, matchId, "confirm"), last = theirs(s, "confirmed");
  await ctx.sql`update match set ${s.side === 0 ? ctx.sql`a_confirmed_at` : ctx.sql`b_confirmed_at`} = ${ctx.now} where id = ${s.id}`;
  await emit(ctx, "match_confirmed_by_player", { both: last }, { matchId: s.id });
  if (last) await tellBothConfirmed(ctx, s);
}

// Calling it off ----------------------------------------------------------------------------------
export async function cancel(ctx: PlayerCtx, matchId: string, reason: CancelReason): Promise<void> {
  const s = await begin(ctx, matchId, "cancel"), asked = s.state === "asked";
  await ctx.sql`update match set state = 'cancelled', cancelled_by = ${s.side}, cancel_reason = ${asked ? "withdrawn" : reason}, closed_at = ${ctx.now} where id = ${s.id}`;
  if (asked) return;
  await ctx.sql`update reschedule set state = 'lapsed' where match_id = ${s.id} and state = 'open'`;
  const noticeHours = (s.starts_at.getTime() - ctx.now.getTime()) / HOUR;
  const about = { matchId: s.id, saidBy: ctx.playerId, at: ctx.now };
  await recordOutcome(ctx, { ...about, playerId: ctx.playerId, opponentId: s.them_id, ...(reason === "cant_make_it" ? { outcome: "cancelled", noticeHours } : { outcome: "not_their_doing" }) });
  await recordOutcome(ctx, { ...about, playerId: s.them_id, opponentId: ctx.playerId, outcome: "not_their_doing" });
  await emit(ctx, "match_cancelled", { reason, notice_hours: noticeHours }, { matchId: s.id });
  await notify(ctx, { to: s.them_id, template: "match_cancelled", params: tellOf(ctx, s), link: `/match/${s.id}`, urgent: soon(ctx, ctx.market.timezone, s.starts_at) });
  await lookAgain(ctx, s.them_id);
}
/**
 * Asks and new times between two people end quietly when one blocks the other. A match already agreed is
 * left for them to decide, unless `leaving`: someone deleting their account won't be there, and nobody is marked down.
 */
export async function endAllBetween(ctx: Ctx, oneId: string, otherId: string, leaving = false): Promise<void> {
  await lockPlayers(ctx, [oneId, otherId]);
  const between = ctx.sql`(m.a_id, m.b_id) in ((${oneId}, ${otherId}), (${otherId}, ${oneId}))`;
  await ctx.sql`update match m set state = 'expired', closed_at = ${ctx.now} where m.state = 'asked' and ${between}`;
  await ctx.sql`update reschedule r set state = 'lapsed' from match m where m.id = r.match_id and r.state = 'open' and ${between}`;
  if (!leaving) return;
  const { timezone } = await market(ctx.sql, ctx.marketId!);
  const off = await ctx.sql<{ id: string; starts_at: Date }[]>`update match m set state = 'cancelled', cancelled_by = case when m.a_id = ${oneId} then 0 else 1 end, cancel_reason = 'left', closed_at = ${ctx.now}
    where m.state = 'scheduled' and m.starts_at > ${ctx.now} and ${between} returning m.id, m.starts_at`;
  for (const m of off) {
    for (const [playerId, opponentId] of [[oneId, otherId], [otherId, oneId]] as const) await recordOutcome(ctx, { playerId, opponentId, matchId: m.id, outcome: "not_their_doing", saidBy: oneId, at: ctx.now });
    await notify(ctx, { to: otherId, template: "match_off", params: { when: whenWords(m.starts_at, ctx.now, timezone) }, link: `/match/${m.id}`, urgent: soon(ctx, timezone, m.starts_at) });
    await lookAgain(ctx, otherId);
  }
}

// On the day --------------------------------------------------------------------------------------
export async function runningLate(ctx: PlayerCtx, matchId: string, minutes: number | null): Promise<void> {
  const s = await begin(ctx, matchId, "late");
  const said = await ctx.sql`select 1 from domain_event where player_id = ${ctx.playerId} and at > ${new Date(ctx.now.getTime() - DAY)} and type = 'running_late' and match_id = ${s.id}`;
  if (said.length >= LATE_MESSAGES) refuse("too_often");
  await emit(ctx, "running_late", { minutes }, { matchId: s.id });
  await notify(ctx, { to: s.them_id, template: "running_late", params: { name: ctx.me.first_name, minutes: minutes ?? 0 }, link: `/match/${s.id}`, urgent: true, once: `late:${s.id}:${ctx.playerId}:${minutes ?? "soon"}` });
}
export async function here(ctx: PlayerCtx, matchId: string): Promise<void> {
  const s = await begin(ctx, matchId, "here");
  await ctx.sql`update match set ${s.side === 0 ? ctx.sql`a_here_at` : ctx.sql`b_here_at`} = ${ctx.now} where id = ${s.id}`;
  await emit(ctx, "arrived", {}, { matchId: s.id });
  if (s.my_no_show === "open") await dispute(ctx, s, ctx.playerId, s.them_id);
}
/**
 * The court they were looking at, `from`, is taken: the match goes to the nearest other one that works and
 * hasn't been found taken, and the other Player is told where. If they said so first, it has already moved.
 */
export async function moveCourt(ctx: PlayerCtx, matchId: string, from: string): Promise<void> {
  const s = await begin(ctx, matchId, "move_court");
  if (s.facility_id !== from) return;
  const near = await ctx.sql<Place[]>`select f.id, f.name, f.meet_at, f.has_lights, f.lat, f.lon from facility f, facility was
    where was.id = ${s.facility_id} and f.market_id = was.market_id and f.active and f.id <> was.id
      and not exists (select from domain_event e where e.type = 'court_taken' and e.at > ${new Date(ctx.now.getTime() - DAY)} and e.match_id = ${s.id} and e.props->>'court' = f.id)
    order by (f.lat - was.lat) ^ 2 + ((f.lon - was.lon) * cos(radians(was.lat))) ^ 2, f.id`;
  const to = near.find((f) => lit(f, s.starts_at, s.minutes, ctx.market.timezone));
  if (!to) refuse("no_other_court");
  await ctx.sql`update match set facility_id = ${to.id} where id = ${s.id}`;
  await emit(ctx, "court_taken", { court: from }, { matchId: s.id });
  await notify(ctx, { to: s.them_id, template: "court_moved", params: { name: ctx.me.first_name, court: to.name, meet: to.meet_at }, link: `/match/${s.id}`, urgent: true });
}

// Someone didn't come -----------------------------------------------------------------------------
type Pair = { id: string; a_id: string; b_id: string; starts_at: Date };
async function outcomes(ctx: Ctx, m: Pair, accusedId: string, accused: "no_show" | "unresolved", other: "not_their_doing" | "unresolved", saidBy: string): Promise<void> {
  const otherId = m.a_id === accusedId ? m.b_id : m.a_id, about = { matchId: m.id, saidBy, at: m.starts_at };
  await recordOutcome(ctx, { ...about, playerId: accusedId, opponentId: otherId, outcome: accused });
  // If the other one didn't come either, that has its own ruling, and this one doesn't undo it.
  const [also] = await ctx.sql`select 1 from no_show where match_id = ${m.id} and accused_id = ${otherId} and state = 'counted'`;
  if (!also) await recordOutcome(ctx, { ...about, playerId: otherId, opponentId: accusedId, outcome: other });
}
/** Two different accounts and no clear evidence: nothing counts unless a person rules on it. */
export async function dispute(ctx: Ctx, m: Pair, accusedId: string, saidBy: string): Promise<void> {
  await ctx.sql`update no_show set state = 'contested' where match_id = ${m.id} and accused_id = ${accusedId}`;
  await outcomes(ctx, m, accusedId, "unresolved", "unresolved", saidBy);
  await emit(ctx, "no_show_contested", {}, { playerId: accusedId, matchId: m.id });
  await notify(ctx, { to: "operator", template: "op_no_show", params: { match: m.id }, link: `/operator/match/${m.id}`, once: `op-no-show:${m.id}` });
}
async function settleNoShow(ctx: Ctx, m: Pair, accusedId: string, counted: boolean, saidBy: string): Promise<void> {
  await ctx.sql`update no_show set state = ${counted ? "counted" : "dropped"} where match_id = ${m.id} and accused_id = ${accusedId}`;
  await ctx.sql`update match m set state = 'cancelled', rating_weight = 0, closed_at = ${ctx.now},
    resolution = case when exists (select from no_show n where n.match_id = m.id and n.state = 'counted') then 'no_show' else 'voided' end
    where m.id = ${m.id} and (m.state = 'scheduled' or m.resolution in ('no_show', 'voided'))`;
  await outcomes(ctx, m, accusedId, counted ? "no_show" : "unresolved", counted ? "not_their_doing" : "unresolved", saidBy);
  if (counted) await emit(ctx, "no_show_counted", {}, { playerId: accusedId, matchId: m.id });
}

export async function reportNoShow(ctx: PlayerCtx, matchId: string): Promise<void> {
  const s = await begin(ctx, matchId, "no_show");
  await ctx.sql`insert into no_show ${ctx.sql({ match_id: s.id, accused_id: s.them_id, reporter_id: ctx.playerId, reported_at: ctx.now, counts_at: new Date(ctx.now.getTime() + ctx.policy.noShowContestHours * HOUR), state: "open" })}`;
  await emit(ctx, "no_show_reported", {}, { matchId: s.id });
  // Tapping "I'm here", or saying the same of the other person, is already an answer.
  if (s.my_no_show === "open") await dispute(ctx, s, ctx.playerId, ctx.playerId);
  if (s.my_no_show !== null || theirs(s, "here")) return dispute(ctx, s, s.them_id, s.them_id);
  await notify(ctx, { to: s.them_id, template: "no_show_reported", params: tellOf(ctx, s), link: `/match/${s.id}` });
}
export async function contest(ctx: PlayerCtx, matchId: string): Promise<void> {
  await dispute(ctx, await begin(ctx, matchId, "contest"), ctx.playerId, ctx.playerId);
}
/** The Operator's decision, which also overturns a no-show already counted. */
export async function rulingNoShow(ctx: Ctx, matchId: string, accusedId: string, counted: boolean): Promise<void> {
  const [m] = await ctx.sql<Pair[]>`select m.id, m.a_id, m.b_id, m.starts_at from match m join no_show n on n.match_id = m.id and n.accused_id = ${accusedId}
    where m.id = ${matchId} and (${ctx.marketId}::text is null or m.market_id = ${ctx.marketId})`;
  if (!m) refuse("not_found");
  await lockPlayers(ctx, [m.a_id, m.b_id]);
  await settleNoShow(ctx, m, accusedId, counted, "operator");
}

// Another time ------------------------------------------------------------------------------------
/** Start slots both people have said they're free for, best first within the mask. */
async function mutual(ctx: PlayerCtx, themId: string, minutes: number) {
  const free = await freeOf(ctx, [ctx.playerId, themId], ctx.market.timezone), a = free.get(ctx.playerId), b = free.get(themId);
  const starts = (x: bigint | undefined, y: bigint | undefined) => (x === undefined || y === undefined ? [] : slots(contiguous(x & y, Math.ceil(minutes / 30))));
  return { free: starts(a?.free, b?.free), preferred: new Set(starts(a?.preferred, b?.preferred)) };
}
/** "Same time next Saturday?" */
function sayAgain(ctx: PlayerCtx, at: Date, wanted: number): string {
  const tz = ctx.market.timezone, words = whenWords(at, ctx.now, tz), then = localNow(at, tz), days = then.today - localNow(ctx.now, tz).today;
  if (then.minute !== wanted) return `How about ${words}?`;
  const day = words.split(",")[0]!, name = day.split(" ")[0]!;
  return `Same time ${days < 2 || days > 7 ? day : days < 5 ? `on ${name}` : `next ${name}`}?`;
}
/** Up to three times that suit both, on different days, as near as we can get to the time of day they had. */
export async function timesThatWork(ctx: PlayerCtx, matchId: string): Promise<TimesThatWork> {
  const [s] = await seen(ctx, ctx.sql`m.id = ${matchId}`);
  if (!s) refuse("not_found");
  const tz = ctx.market.timezone, { today } = localNow(ctx.now, tz), wanted = localNow(s.starts_at, tz).minute;
  const [f] = await ctx.sql<Place[]>`select id, name, meet_at, has_lights, lat, lon from facility where id = ${s.facility_id} and active`;
  if (!f || never(s) || !(await reachable(ctx, s.them_id))) return { times: [], again: null };
  const taken = await ctx.sql<{ starts_at: Date; minutes: number }[]>`select starts_at, minutes from match where state = 'scheduled' and id <> ${s.id} and starts_at > ${new Date(ctx.now.getTime() - DAY)}
    and (a_id in (${ctx.playerId}, ${s.them_id}) or b_id in (${ctx.playerId}, ${s.them_id}))`;
  const { free, preferred } = await mutual(ctx, s.them_id, s.minutes);
  const days = new Map<number, { slot: number; at: Date; liked: boolean }>();
  for (const slot of free) {
    const at = slotToInstant(slot, today, tz), t = at.getTime(), liked = preferred.has(slot), best = days.get(dayOf(slot));
    if (t - ctx.now.getTime() < GET_READY || t - ctx.now.getTime() > FURTHEST || t === s.starts_at.getTime() || !lit(f, at, s.minutes, tz)) continue;
    if (taken.some((m) => m.starts_at.getTime() < t + s.minutes * MINUTE + BETWEEN && m.starts_at.getTime() + m.minutes * MINUTE > t - BETWEEN)) continue;
    const off = (x: number) => Math.abs(minuteOf(x) - wanted);
    if (!best || (liked && !best.liked) || (liked === best.liked && off(slot) < off(best.slot))) days.set(dayOf(slot), { slot, at, liked });
  }
  const three = [...days.values()].sort((x, y) => Number(y.liked) - Number(x.liked) || x.slot - y.slot).slice(0, 3).sort((x, y) => x.slot - y.slot);
  const when = (at: Date): When => ({ startsAt: at.toISOString(), words: whenWords(at, ctx.now, tz) });
  const same = [...days.values()].find(({ slot, at }) => minuteOf(slot) === wanted && localNow(at, tz).weekday === localNow(s.starts_at, tz).weekday) ?? three[0];
  return { times: three.map(({ at }) => when(at)), again: same ? { ...when(same.at), say: sayAgain(ctx, same.at, wanted) } : null };
}
/** Asks to move the match. Asking back with another time answers theirs. */
export async function proposeTime(ctx: PlayerCtx, matchId: string, start: Date): Promise<void> {
  const s = await begin(ctx, matchId, "propose_time"), tz = ctx.market.timezone;
  if (start.getTime() === s.starts_at.getTime()) refuse("time_gone");
  await checkPlayable(ctx, s.facility_id, start, s.minutes);
  await checkBothFree(ctx, s.them_id, start, s.minutes, s.id);
  if (!(await mutual(ctx, s.them_id, s.minutes)).free.includes(instantToSlot(start, localNow(ctx.now, tz).today, tz))) refuse("time_gone");
  if (s.move_id) await emit(ctx, "reschedule_answered", { answer: "counter" }, { matchId: s.id });
  await ctx.sql`update reschedule set state = case when id = ${s.move_id} then 'countered' else 'lapsed' end where match_id = ${s.id} and state = 'open'`;
  await ctx.sql`insert into reschedule ${ctx.sql({ id: ulid(), match_id: s.id, by_id: ctx.playerId, starts_at: start, state: "open", answer_by: answerBy(ctx, Math.min(start.getTime(), s.starts_at.getTime())), created_at: ctx.now })}`;
  await emit(ctx, "reschedule_proposed", { hours_moved: (start.getTime() - s.starts_at.getTime()) / HOUR }, { matchId: s.id });
  await notify(ctx, { to: s.them_id, template: "new_time", params: tellOf(ctx, s, start), link: `/match/${s.id}`, urgent: soon(ctx, tz, start) || soon(ctx, tz, s.starts_at) });
}
export async function answerTime(ctx: PlayerCtx, matchId: string, yes: boolean): Promise<void> {
  const s = await begin(ctx, matchId, yes ? "accept_time" : "decline_time"), start = s.move_to!;
  if (yes) {
    if (!s.f_active) refuse("time_gone");
    await checkBothFree(ctx, s.them_id, start, s.minutes, s.id);
  }
  await ctx.sql`update reschedule set state = ${yes ? "accepted" : "declined"} where id = ${s.move_id}`;
  await emit(ctx, "reschedule_answered", { answer: yes ? "accept" : "decline" }, { matchId: s.id });
  if (!yes) return notify(ctx, { to: s.them_id, template: "new_time_no", params: tellOf(ctx, s), link: `/match/${s.id}`, urgent: soon(ctx, ctx.market.timezone, s.starts_at) });
  const sure = confirmsAtOnce(ctx, start);
  await ctx.sql`update match set starts_at = ${start}, a_confirmed_at = ${sure}, b_confirmed_at = ${sure} where id = ${s.id}`;
  await dropClashes(ctx, [ctx.playerId, s.them_id], start, s.minutes);
  if (sure) await tellBothConfirmed(ctx, s, start);
  else await notify(ctx, { to: s.them_id, template: "new_time_yes", params: tellOf(ctx, s, start), link: `/match/${s.id}`, urgent: soon(ctx, ctx.market.timezone, start) });
}

// Because time passed -----------------------------------------------------------------------------
type JobCtx = Ctx & { marketId: string };

async function askExpiry(ctx: JobCtx): Promise<number> {
  const gone = await lockWhere(ctx, () => ctx.sql`m.state = 'asked' and m.answer_by <= ${ctx.now}`);
  await ctx.sql`update match set state = 'expired', closed_at = ${ctx.now} where id = any(${gone.map((m) => m.id)})`;
  for (const m of gone) {
    await emit(ctx, "ask_expired", {}, { playerId: m.a_id, matchId: m.id });
    await notify(ctx, { to: m.a_id, template: "ask_expired", params: { name: m.b_name }, link: `/match/${m.id}` });
  }
  const moves = await ctx.sql`update reschedule r set state = 'lapsed' from match m where m.id = r.match_id and m.market_id = ${ctx.marketId} and r.state = 'open' and r.answer_by <= ${ctx.now} returning 1`;
  return gone.length + moves.length;
}

async function confirmReminder(ctx: JobCtx, market: Market): Promise<number> {
  const tz = market.timezone, { today, minute } = localNow(ctx.now, tz), { confirmReminderMinute: from, confirmByMinute: by } = ctx.policy;
  if (minute < from || minute >= by) return 0;
  const silent = await ctx.sql<{ id: string; starts_at: Date; to: string; name: string; key: string }[]>`
    select m.id, m.starts_at, me.id as to, them.first_name as name, k.key
    from match m join player me on (me.id = m.a_id and m.a_confirmed_at is null) or (me.id = m.b_id and m.b_confirmed_at is null)
      join player them on them.id = case when me.id = m.a_id then m.b_id else m.a_id end
      cross join lateral (select concat_ws(':', 'confirm', m.id, me.id, extract(epoch from m.starts_at)::bigint) as key) k
    where m.market_id = ${market.id} and m.state = 'scheduled' and m.starts_at >= ${toInstant(today + 1, 0, tz)} and m.starts_at < ${toInstant(today + 2, 0, tz)}
      and not exists (select from notification_delivery where dedupe_key = k.key)`;
  for (const m of silent) await notify(ctx, { to: m.to, template: "confirm_please", params: { name: m.name, when: whenWords(m.starts_at, ctx.now, tz), by: clock(by) }, link: `/match/${m.id}`, urgent: true, once: m.key });
  return silent.length;
}

async function confirmRelease(ctx: JobCtx, market: Market): Promise<number> {
  const { today, minute } = localNow(ctx.now, market.timezone), before = toInstant(today + (minute >= ctx.policy.confirmByMinute ? 2 : 1), 0, market.timezone);
  // A match that has already started is not released, however late this runs: they may be playing it.
  const loose = await lockWhere(ctx, () => ctx.sql`m.state = 'scheduled' and (m.a_confirmed_at is null or m.b_confirmed_at is null) and m.starts_at > ${ctx.now} and m.starts_at < ${before}`);
  if (!loose.length) return 0;
  const ids = loose.map((m) => m.id);
  await ctx.sql`update match set state = 'cancelled', cancel_reason = 'unconfirmed', closed_at = ${ctx.now} where id = any(${ids})`;
  // Someone who asked for another time and got no answer wasn't silent.
  const moves = await ctx.sql<{ match_id: string; by_id: string }[]>`update reschedule set state = 'lapsed' where match_id = any(${ids}) and state = 'open' returning match_id, by_id`;
  for (const m of loose) {
    const sides = [{ id: m.a_id, other: m.b_id, name: m.b_name, ok: m.a_confirmed_at }, { id: m.b_id, other: m.a_id, name: m.a_name, ok: m.b_confirmed_at }]
      .map((p) => ({ ...p, silent: p.ok === null && !moves.some((r) => r.match_id === m.id && r.by_id === p.id) }));
    await emit(ctx, "match_released", { silent_sides: sides.filter((p) => p.silent).length }, { playerId: null, matchId: m.id });
    for (const p of sides) {
      await recordOutcome(ctx, { playerId: p.id, opponentId: p.other, matchId: m.id, outcome: p.silent ? "went_silent" : "not_their_doing", saidBy: "clock", at: ctx.now });
      const template: Template = p.silent ? "you_went_silent" : "match_released";
      await notify(ctx, { to: p.id, template, params: { name: p.name }, link: `/match/${m.id}`, urgent: true });
      if (!p.silent) await lookAgain(ctx, p.id);
    }
  }
  return loose.length;
}

async function noShowCounts(ctx: JobCtx): Promise<number> {
  const due = () => ctx.sql`exists (select from no_show n where n.match_id = m.id and n.state = 'open' and n.counts_at <= ${ctx.now})`;
  const matches = await lockWhere(ctx, due);
  const claims = await ctx.sql<{ match_id: string; accused_id: string }[]>`select match_id, accused_id from no_show where match_id = any(${matches.map((m) => m.id)}) and state = 'open' and counts_at <= ${ctx.now}`;
  for (const c of claims) {
    const m = matches.find((x) => x.id === c.match_id)!;
    // They have since agreed a score, so it was played after all.
    if (m.state !== "scheduled") await ctx.sql`update no_show set state = 'dropped' where match_id = ${m.id} and accused_id = ${c.accused_id}`;
    else await settleNoShow(ctx, m, c.accused_id, true, "clock");
  }
  return claims.length;
}

/** Looks at each match in the hour after it comes within twelve hours, several times: a forecast may not be there at first. */
async function weatherCheck(ctx: JobCtx, market: Market): Promise<number> {
  const { weather } = ctx.deps.providers;
  if (!weather || localNow(ctx.now, market.timezone).minute % RAIN_EVERY_MINUTES) return 0;
  const now = ctx.now.getTime();
  const near = await ctx.sql<(Named & { lat: number; lon: number })[]>`select m.*, a.first_name as a_name, b.first_name as b_name, f.lat, f.lon
    from match m join player a on a.id = m.a_id join player b on b.id = m.b_id join facility f on f.id = m.facility_id
    where m.market_id = ${market.id} and m.state = 'scheduled' and m.starts_at > ${new Date(now + RAIN_AHEAD - HOUR)} and m.starts_at <= ${new Date(now + RAIN_AHEAD)}
      and not exists (select from notification_delivery where dedupe_key = concat_ws(':', 'rain', m.id, m.a_id, (extract(epoch from m.starts_at) * 1000)::bigint))`;
  const chances = new Map<string, Promise<number | null>>(), place = (m: MatchRow) => `${m.facility_id} ${m.starts_at.getTime()}`;
  for (const m of near) if (!chances.has(place(m))) chances.set(place(m), weather.chanceOfRain(m.lat, m.lon, m.starts_at));
  let told = 0;
  for (const m of near) {
    if (((await chances.get(place(m))) ?? 0) < RAIN_PERCENT) continue;
    const when = whenWords(m.starts_at, ctx.now, market.timezone);
    for (const [to, name] of [[m.a_id, m.b_name], [m.b_id, m.a_name]] as const)
      await notify(ctx, { to, template: "rain_likely", params: { name, when }, link: `/match/${m.id}`, urgent: true, once: `rain:${m.id}:${to}:${m.starts_at.getTime()}` });
    told++;
  }
  return told;
}

export const matchJobs: Job[] = [
  { name: "ask_expiry", every: "minute", run: askExpiry },
  { name: "confirm_reminder", every: "minute", run: confirmReminder },
  { name: "confirm_release", every: "minute", run: confirmRelease },
  { name: "no_show_counts", every: "minute", run: noShowCounts },
  { name: "weather_check", every: "minute", outside: true, run: weatherCheck },
];
