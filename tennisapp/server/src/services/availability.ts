/** When people are free. Rules are wall-clock and weekly or for one date; masks are made here, never on a phone. */
import { DAYS, EMPTY, TOTAL_SLOTS, window, type Mask } from "@rally/domain/availability";
import { maskOf, runs, windowsOf, type FreeWindow } from "@rally/domain/free";
import { dayFromIso, instantToSlot, isoDay, localNow } from "@rally/domain/zone";
import { ulid } from "ulid";
import type { Ctx, PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import type { Job } from "../jobs.js";
import { notify } from "../notify.js";
import { refuse } from "../refusal.js";
import { clock } from "../words.js";
import { lookAgain } from "./offers.js";

export type { FreeWindow };
export type Free = { free: Mask; preferred: Mask };

const HOUR = 3_600_000;
/** Everything from this moment on; a half hour already begun has gone. */
export const from = (at: Date, today: number, tz: string): Mask => ((1n << BigInt(TOTAL_SLOTS)) - 1n) & -1n << BigInt(Math.max(0, instantToSlot(new Date(at.getTime() + 30 * 60_000 - 1), today, tz)));

/** Everyone's next 21 days, counted from the Market's today. People with nothing saved are absent. */
export async function freeOf(ctx: Ctx, playerIds: string[], timezone: string): Promise<Map<string, Free>> {
  const { today } = localNow(ctx.now, timezone);
  // Many people share a Saturday morning, so each different window is worked out once.
  const rows = await ctx.sql<Array<Saved & { ids: string[] }>>`
    select weekday, on_date::text as date, from_minute as from, to_minute as to, strength, array_agg(player_id) as ids from availability
    where player_id = any(${playerIds}) and (on_date is null or on_date between ${isoDay(today)} and ${isoDay(today + DAYS - 1)}) group by 1, 2, 3, 4, 5`;
  const left = from(ctx.now, today, timezone), withNotice = from(new Date(ctx.now.getTime() + ctx.policy.noticeHours * HOUR), today, timezone);
  const out = new Map<string, Free>();
  for (const r of rows) {
    const mask = maskOf([windowOf(r)], today) & (r.strength === "soft" ? withNotice : left);
    for (const id of r.ids) {
      const was = out.get(id) ?? { free: EMPTY, preferred: EMPTY };
      out.set(id, { free: was.free | mask, preferred: r.strength === "preferred" ? was.preferred | mask : was.preferred });
    }
  }
  return out;
}

// What someone has saved --------------------------------------------------------------------------
type Strength = "preferred" | "hard" | "soft";
type Saved = { weekday: number | null; date: string | null; from: number; to: number; strength: Strength };
const windowOf = ({ weekday, date, from, to }: Omit<Saved, "strength">): FreeWindow => (weekday === null ? { date: date!, from, to } : { weekday, from, to });

/** One person's times: half hours of one day, under "6" for every Saturday or "2026-12-26" for one. */
type Times = Map<string, Mask>;
const add = (t: Times, key: string | number, bits: Mask) => t.set(String(key), (t.get(String(key)) ?? EMPTY) | bits);
const less = (t: Times, key: string | number, bits: Mask) => t.set(String(key), (t.get(String(key)) ?? EMPTY) & ~bits);
const bits = (w: { from: number; to: number }) => window(0, w.from, w.to);
const timesOf = (windows: FreeWindow[]): Times => windows.reduce((t, w) => add(t, "date" in w ? w.date : w.weekday, bits(w)), new Map() as Times);
const weekdayOn = (date: string) => (dayFromIso(date) + 4) % 7;
/** As few windows as cover it. A date says nothing its weekday doesn't already say. */
const windowsIn = (t: Times): FreeWindow[] => [...t].flatMap(([key, mask]): FreeWindow[] =>
  key.length === 1 ? runs(mask).map((r) => ({ weekday: Number(key), ...r })) : runs(mask & ~(t.get(String(weekdayOn(key))) ?? EMPTY)).map((r) => ({ date: key, ...r })));

const saved = (ctx: PlayerCtx) => ctx.sql<Array<Saved & { created_at: Date }>>`
  select weekday, on_date::text as date, from_minute as from, to_minute as to, strength, created_at from availability
  where player_id = ${ctx.playerId} and (on_date is null or on_date >= ${isoDay(localNow(ctx.now, ctx.market.timezone).today)}) order by on_date nulls first, weekday, from_minute`;
const timesSaid = (rows: Saved[]) => timesOf(rows.filter((r) => r.strength !== "soft").map(windowOf));

async function change(ctx: PlayerCtx, source: "chips" | "talk", to: (was: Times, flexible: boolean) => { times: Times; flexible: boolean }): Promise<void> {
  const { sql, playerId, now } = ctx;
  await sql`select 1 from player where id = ${playerId} for update`;
  const rows = await saved(ctx), next = to(timesSaid(rows), rows.some((r) => r.strength === "soft"));
  const windows = windowsIn(next.times);
  // How long someone has been waiting for a first Offer starts when they first said, not when they last changed a chip.
  const since = rows.reduce((first, r) => (r.created_at < first ? r.created_at : first), now);
  const row = (w: FreeWindow, strength: Strength) => ({ id: ulid(), player_id: playerId, weekday: "date" in w ? null : w.weekday, on_date: "date" in w ? w.date : null,
    from_minute: w.from, to_minute: w.to, strength, created_at: since });
  const all = [...windows.map((w) => row(w, "preferred")), ...(next.flexible ? FLEXIBLE.map((w) => row(w, "soft")) : [])];
  await sql`delete from availability where player_id = ${playerId}`;
  if (all.length) await sql`insert into availability ${sql(all)}`;
  await sql`update player set availability_confirmed_at = ${now} where id = ${playerId}`;
  await emit(ctx, "availability_saved", { source, windows: windows.length });
  // Someone who has just told us when they're free shouldn't wait until tomorrow to see who's here.
  if (!rows.length && all.length) await lookAgain(ctx, playerId);
}

/** Adds times someone said out loud. A mask covering a weekday in all three weeks is a weekly rule. */
export async function addSpoken(ctx: PlayerCtx, mask: Mask): Promise<void> {
  const said = timesOf(windowsOf(mask, localNow(ctx.now, ctx.market.timezone).today));
  if (said.size) await change(ctx, "talk", (times, flexible) => { for (const [key, b] of said) add(times, key, b); return { times, flexible }; });
}

// The chips ---------------------------------------------------------------------------------------
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
type Part = "morning" | "afternoon" | "evening";
const PARTS: Record<Part, { from: number; to: number }> = { morning: { from: 480, to: 720 }, afternoon: { from: 720, to: 1020 }, evening: { from: 1080, to: 1260 } };
const chip = <I extends string>(id: I, weekday: number, part: Part) => ({ id, weekday, ...PARTS[part], name: `${DAY_NAMES[weekday]} ${part}` });
const WEEKDAYS = [chip("mon_evening", 1, "evening"), chip("tue_evening", 2, "evening"), chip("wed_evening", 3, "evening"), chip("thu_evening", 4, "evening")];
const OTHERS = [chip("fri_evening", 5, "evening"), chip("sat_morning", 6, "morning"), chip("sat_afternoon", 6, "afternoon"), chip("sun_morning", 0, "morning"), chip("sun_afternoon", 0, "afternoon")];
const CHIPS = [...WEEKDAYS, ...OTHERS];
export type ChipId = (typeof CHIPS)[number]["id"];
export const CHIP_IDS = CHIPS.map((c) => c.id) as [ChipId, ...ChipId[]];
/** Confirming a schedule is easier than writing one, and weekend mornings are when most people play. */
const SUGGESTED: ChipId[] = ["sat_morning", "sun_morning"];
/** "I can usually make something work with a day's notice." */
const FLEXIBLE: FreeWindow[] = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 480, to: 1260 }));

const isOn = (t: Times, c: (typeof CHIPS)[number]) => (bits(c) & ~(t.get(String(c.weekday)) ?? EMPTY)) === EMPTY;
const hours = (w: { from: number; to: number }) => `${clock(w.from)} to ${clock(w.to % 1440)}`;
const idOf = (w: FreeWindow) => `${"date" in w ? w.date : w.weekday}:${w.from}-${w.to}`;
const wordsOf = (w: FreeWindow) => "date" in w
  ? `${DAY_NAMES[weekdayOn(w.date)]}, ${new Date(w.date).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric" })}, ${hours(w)}` : `${DAY_NAMES[w.weekday]}s, ${hours(w)}`;
/** Whatever they said that no chip shows. */
const besides = (t: Times): FreeWindow[] => {
  const rest = new Map(t);
  for (const c of CHIPS) if (isOn(t, c)) less(rest, c.weekday, bits(c));
  return windowsIn(rest).filter((w) => !("date" in w) || bits(w) & ~(t.get(String(weekdayOn(w.date))) ?? EMPTY));
};

export type TimesView = {
  /** False: nothing is saved yet, and the chips shown as on are a suggestion. */
  saved: boolean;
  chips: Array<{ id: string; label: string; hours: string; on: boolean; parts?: Array<{ id: ChipId; label: string; on: boolean }> }>;
  flexible: boolean;
  also: Array<{ id: string; words: string }>;
  stale: boolean;
  people: People;
  oneTime: { say: string; add: ChipId | null } | null;
};
export async function times(ctx: PlayerCtx): Promise<TimesView> {
  const rows = await saved(ctx), t = rows.length ? timesSaid(rows) : timesOf(CHIPS.filter((c) => SUGGESTED.includes(c.id)).map(({ weekday, from, to }) => ({ weekday, from, to })));
  const flexible = rows.some((r) => r.strength === "soft"), on = CHIPS.filter((c) => isOn(t, c)), also = besides(t);
  const show = (c: (typeof CHIPS)[number], label = c.name) => ({ id: c.id, label, on: on.includes(c) });
  const reach = await reached(ctx, [...windowsIn(t), ...(flexible ? FLEXIBLE : [])], CHIPS.filter((c) => !on.includes(c)));
  return {
    saved: rows.length > 0,
    chips: [{ id: "weekday_evenings", label: "Weekday evenings", hours: hours(PARTS.evening), on: WEEKDAYS.every((c) => on.includes(c)), parts: WEEKDAYS.map((c) => show(c, DAY_NAMES[c.weekday])) },
      ...OTHERS.map((c) => ({ ...show(c), hours: hours(c) }))],
    flexible, also: also.map((w) => ({ id: idOf(w), words: wordsOf(w) })),
    stale: rows.length > 0 && stale(ctx, ctx.me.availability_confirmed_at),
    people: people(reach.now), oneTime: on.length + also.length === 1 && !flexible ? oneTime(reach.more) : null,
  };
}
const stale = (ctx: Ctx, confirmed: Date | null) => confirmed === null || confirmed.getTime() <= tenDaysAgo(ctx).getTime();
const tenDaysAgo = (ctx: Ctx) => new Date(ctx.now.getTime() - ctx.policy.staleAvailabilityDays * 24 * HOUR);

/** `on` is every chip as it should be. Times said out loud stay unless they are dropped. */
export async function setTimes(ctx: PlayerCtx, { on, flexible, drop }: { on: ChipId[]; flexible: boolean; drop: string[] }): Promise<TimesView> {
  await change(ctx, "chips", (t) => {
    const rest = besides(t);
    for (const c of CHIPS) if (on.includes(c.id) !== isOn(t, c)) (on.includes(c.id) ? add : less)(t, c.weekday, bits(c));
    for (const w of rest) if (drop.includes(idOf(w))) less(t, "date" in w ? w.date : w.weekday, bits(w));
    return { times: t, flexible };
  });
  return times({ ...ctx, me: { ...ctx.me, availability_confirmed_at: ctx.now } });
}

export async function confirmTimes(ctx: PlayerCtx): Promise<void> {
  const done = await ctx.sql`update player set availability_confirmed_at = ${ctx.now} where id = ${ctx.playerId} and exists (select from availability where player_id = ${ctx.playerId}) returning 1`;
  if (!done.length) refuse("not_yet");
  await emit(ctx, "availability_confirmed", {});
}

// How many people that reaches --------------------------------------------------------------------
export type People = { about: number | null; meter: boolean; say: string };
/** Never a number the Market cannot back: none under 12, and "about", in fives, above it. */
const about = (n: number) => (n < 12 ? null : Math.round(n / 5) * 5);
export const people = (n: number): People => ({ about: about(n), meter: n < 25, say: n < 12 ? "Rally is still filling up here. Every extra time helps." : `About ${about(n)} players share your times.` });

function oneTime(more: Map<ChipId, number>): { say: string; add: ChipId | null } {
  const [best] = [...more].sort(([, x], [, y]) => y - x), cost = "With one time a week, matches come slowly.";
  if (!best) return { say: cost, add: null };
  const [id, n] = best, { name } = CHIPS.find((c) => c.id === id)!;
  return { add: id, say: `${cost} Adding ${name} ${about(n) ? `reaches about ${about(n)} more players` : "helps the most"}.` };
}

/** People near this level who share a window long enough for a match: with these times, and how many more with each chip besides. */
async function reached(ctx: PlayerCtx, windows: FreeWindow[], chips: typeof CHIPS): Promise<{ now: number; more: Map<ChipId, number> }> {
  const { sql, me } = ctx, { today } = localNow(ctx.now, ctx.market.timezone);
  const mine = [...windows.map((w) => ({ chip: "", weekday: "date" in w ? weekdayOn(w.date) : w.weekday, date: "date" in w ? w.date : null, from: w.from, to: w.to })),
    ...chips.map((c) => ({ chip: c.id, weekday: c.weekday, date: null, from: c.from, to: c.to }))];
  const rows = await sql<{ chip: ChipId | ""; n: number }[]>`
    with hit as (
      select distinct m.chip, p.id
      from jsonb_to_recordset(${sql.json(mine)}) as m (chip text, weekday int, date date, "from" int, "to" int)
        join availability a on coalesce(a.weekday, extract(dow from a.on_date)) = m.weekday and (a.on_date is null or a.on_date between ${isoDay(today)} and ${isoDay(today + DAYS - 1)} and a.on_date = coalesce(m.date, a.on_date))
          and least(a.to_minute, m."to") - greatest(a.from_minute, m."from") >= ${ctx.policy.matchMinutes}
        join player p on p.id = a.player_id
      where p.market_id = ${me.market_id} and p.id <> ${me.id} and p.deleted_at is null and p.paused_at is null and p.synthetic = ${me.synthetic}
        -- The same comfort as rank(): nobody's first three matches are more than one level away.
        and abs(p.mu - ${me.mu}::float8) <= case when least(p.matches_counted, ${me.matches_counted}) >= 3 then 2 else 1 end
        and not exists (select from block where (blocker_id, blocked_id) in ((p.id, ${me.id}), (${me.id}, p.id))))
    select chip, count(*)::int as n from hit where chip = '' or id not in (select id from hit where chip = '') group by chip order by chip`;
  return { now: rows.find((r) => r.chip === "")?.n ?? 0, more: new Map(rows.flatMap((r) => (r.chip ? [[r.chip, r.n]] : []))) };
}

// Going stale -------------------------------------------------------------------------------------
export const availabilityJobs: Job[] = [{
  name: "availability_stale", every: { atLocalMinute: 10 * 60 },
  async run(ctx, market) {
    // Days that have gone are nothing to confirm, or to be matched on.
    await ctx.sql`delete from availability a using player p where p.id = a.player_id and p.market_id = ${market.id} and a.on_date < ${isoDay(localNow(ctx.now, market.timezone).today)}`;
    const rows = await ctx.sql<{ id: string; confirmed: Date }[]>`
      select p.id, c.confirmed from player p cross join lateral (
        select coalesce(p.availability_confirmed_at, min(a.created_at)) as confirmed from availability a where a.player_id = p.id having count(*) > 0) c
      where p.market_id = ${market.id} and p.deleted_at is null and p.paused_at is null and c.confirmed <= ${tenDaysAgo(ctx)}
        and not exists (select from domain_event e where e.player_id = p.id and e.type = 'availability_went_stale' and e.at > c.confirmed) order by p.id`;
    for (const { id, confirmed } of rows) {
      await emit(ctx, "availability_went_stale", {}, { playerId: id });
      await notify(ctx, { to: id, template: "still_free", params: {}, link: "/times", once: `still-free:${id}:${confirmed.toISOString()}` });
    }
    return rows.length;
  },
}];
