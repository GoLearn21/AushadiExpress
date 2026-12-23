/**
 * One pass over one Market: who is offered whom, when and where, and why. Pure, so it can run on
 * another machine unchanged. `rank` does all the scoring; this decides who gets which Offer.
 */
import { contiguous, minuteOf, dayOf, SLOTS_PER_DAY, type Mask } from "./availability.js";
import { dayBits, weekdayOf } from "./free.js";
import { rank, type Court, type Player } from "./match.js";

export type Person = Omit<Player, "travelMinutes" | "matchesTogetherLast90Days" | "blocked"> & {
  maxTravelMinutes: number;
  synthetic: boolean;
  /** Offers already out with this person in them. */
  inPlay: number;
  /** When they would take an Offer. Null for someone who can be offered to others but gets none now. */
  seeking: { free: Mask; preferred: Mask } | null;
};
export type MarketNow = {
  /** Days since 1970, local; slots count from its midnight. */
  today: number; nowMinute: number; slotsNeeded: number;
  people: Person[];
  /** `playable`: half hours in daylight, or all of them under lights. */
  courts: Array<Court & { playable: Mask }>;
  /** Driving, facility to facility. */
  minutes: Record<string, Record<string, number>>;
  /** Blocked, turned down or asked lately. Order means nothing. */
  never: Array<[string, string]>;
  /** Matches these two have played in the last 90 days. */
  together: Array<[string, string, number]>;
};

export type Part = "morning" | "afternoon" | "evening";
export type Reason =
  | { template: "both_free"; params: { weekday: number; part: Part } }
  | { template: "around_level" | "easier_start" | "reliable"; params: Record<string, never> }
  | { template: "minutes_apart"; params: { minutes: number } }
  | { template: "played"; params: { matches: number } };
/** Everything the score was made from, kept so the weights can be re-fitted on what happened. */
export type Fit = { level_gap: number; travel_minutes: number; both_preferred: boolean; expected: number; together: number; seeker_phi: number; candidate_phi: number; seeker_matches: number; candidate_matches: number };
export type Made = { seekerId: string; candidateId: string; courtId: string; slot: number; /** Out of 10,000. */ score: number; reasons: Reason[]; fit: Fit };
export type NearFit = { gap: number; slot: number; minutes: number };
export type Waiting = { playerId: string; /** How many people they could play. */ pool: number; nearFits: NearFit[] };

const MAX_IN_PLAY = 2;
/** How many people sharing a time are ranked for each seeker, nearest in level first: 500, or fewer once a Market is so big that a pass would take minutes. */
const lookAt = (people: number) => Math.min(500, Math.max(60, Math.floor(600_000 / people)));
const MAX_GAP = 2, GET_READY = 60;
const WHOLE_DAY = (1n << BigInt(SLOTS_PER_DAY)) - 1n;
const by = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

type Option = Made & { candidate: Person };

export function run(m: MarketNow): { offers: Made[]; holds: Waiting[]; pairs: number } {
  const courts = new Map(m.courts.map((c) => [c.id, c])), n = m.slotsNeeded, enough = lookAt(m.people.length);
  const never = lookup(m.never.map(([a, b]) => [a, b, 1])), together = lookup(m.together);
  // Playing at someone's court means playing when that court can be played.
  const people = m.people.map((p) => {
    const playable = courts.get(p.courtId)?.playable ?? 0n, free = p.free & playable, preferred = p.preferred & playable;
    return { ...p, free, preferred, starts: contiguous(free, n), ideal: contiguous(preferred, n) };
  }).sort((x, y) => x.rating.mu - y.rating.mu || by(x.id, y.id));
  const later = new Map<number, Mask>();
  /** Starts that leave time to get ready and drive. */
  const reachable = (travel: number) => {
    let mask = later.get(travel);
    if (mask === undefined) later.set(travel, mask = -1n << BigInt(Math.max(0, Math.ceil((m.nowMinute + travel + GET_READY) / 30))));
    return mask;
  };

  const options = new Map<string, Option[]>();
  people.forEach((p, at) => {
    if (!p.seeking) return;
    const mine = contiguous(p.seeking.free, n), ideal = contiguous(p.seeking.preferred, n);
    const drive = m.minutes[p.courtId] ?? {}, apart = never.get(p.id), before = together.get(p.id);
    // Each pair is ranked on its first good day alone: a mask of one day is far cheaper to read than three weeks.
    const byDay = new Map<number, Array<Player & { ideal: boolean }>>();
    let found = 0;
    for (let lo = at - 1, hi = at + 1; mine > 0n && found < enough;) {
      const down = people[lo], up = people[hi];
      const below = down ? p.rating.mu - down.rating.mu : Infinity, above = up ? up.rating.mu - p.rating.mu : Infinity;
      if (Math.min(below, above) > MAX_GAP) break;
      const q = below <= above ? (lo--, down!) : (hi++, up!);
      const travelMinutes = drive[q.courtId] ?? Infinity;
      if (q.synthetic !== p.synthetic || travelMinutes > p.maxTravelMinutes) continue;
      const shared = mine & q.starts & reachable(travelMinutes);
      if (shared === 0n || apart?.has(q.id)) continue;
      const best = ideal & q.ideal & reachable(travelMinutes), day = firstDay(best || shared);
      const player = {
        ...q, travelMinutes, matchesTogetherLast90Days: before?.get(q.id) ?? 0, ideal: best > 0n,
        free: dayBits(p.seeking.free & q.free, day), preferred: dayBits(p.seeking.preferred & q.preferred, day),
      };
      if (byDay.get(day)?.push(player) === undefined) byDay.set(day, [player]);
      found++;
    }
    const mineAre: Option[] = [];
    for (const [day, players] of byDay) {
      const ranked = rank({ rating: p.rating, free: WHOLE_DAY, preferred: WHOLE_DAY }, players, courts, {
        asked: null, maxTravelMinutes: p.maxTravelMinutes, slotsNeeded: n, lightAtMinute: 0, darkAtMinute: 1440, nowMinute: m.nowMinute - day * 1440 });
      for (const o of ranked) {
        const q = o.player as (typeof players)[number] & Person, slot = o.slot + day * SLOTS_PER_DAY;
        mineAre.push({
          seekerId: p.id, candidateId: q.id, courtId: o.court.id, slot, score: Math.round(o.score * 10_000), candidate: q, reasons: [],
          fit: { level_gap: o.levelGap, travel_minutes: q.travelMinutes, both_preferred: q.ideal, expected: q.commitment.expected, together: q.matchesTogetherLast90Days,
            seeker_phi: p.rating.phi, candidate_phi: q.rating.phi, seeker_matches: p.rating.matchesCounted, candidate_matches: q.rating.matchesCounted },
        });
      }
    }
    options.set(p.id, mineAre.sort((x, y) => y.score - x.score || x.slot - y.slot || by(x.candidateId, y.candidateId)));
  });

  // Two people who are each other's best come first; then the best score, then the soonest.
  const mutual = (o: Option) => options.get(o.candidateId)?.[0]?.candidateId === o.seekerId && options.get(o.seekerId)![0] === o;
  const queue = [...options.values()].flat().map((o) => ({ o, mutual: mutual(o) ? 1 : 0 }))
    .sort((x, y) => y.mutual - x.mutual || y.o.score - x.o.score || x.o.slot - y.o.slot || by(x.o.seekerId, y.o.seekerId) || by(x.o.candidateId, y.o.candidateId));
  const offered = new Map<string, Option>(), inPlay = new Map(people.map((p) => [p.id, p.inPlay]));
  for (const { o } of queue) {
    if (offered.has(o.seekerId) || inPlay.get(o.candidateId)! >= MAX_IN_PLAY || offered.get(o.candidateId)?.candidateId === o.seekerId) continue;
    offered.set(o.seekerId, o);
    inPlay.set(o.candidateId, inPlay.get(o.candidateId)! + 1);
  }
  return {
    offers: [...offered.values()].map(({ candidate, ...o }) => ({ ...o, reasons: why(o, candidate, m.today) })),
    holds: [...options].sort(([x], [y]) => by(x, y)).map(([playerId, all]) => ({ playerId, pool: all.length,
      nearFits: all.filter((o) => offered.get(playerId) !== o).slice(0, 3).map((o) => ({ gap: o.fit.level_gap, slot: o.slot, minutes: o.fit.travel_minutes })) })),
    pairs: queue.length,
  };
}

function why({ slot, fit }: Omit<Made, "reasons">, { commitment: c }: Person, today: number): Reason[] {
  const all: Array<Reason | false> = [
    { template: "both_free", params: { weekday: weekdayOf(today + dayOf(slot)), part: partOf(minuteOf(slot)) } },
    fit.seeker_matches < 3 && fit.level_gap <= -0.1 ? { template: "easier_start", params: {} } : Math.abs(fit.level_gap) <= 0.35 && { template: "around_level", params: {} },
    c.standing === "reliable" && { template: "reliable", params: {} },
    fit.travel_minutes <= 15 && { template: "minutes_apart", params: { minutes: fit.travel_minutes } },
    c.played > 0 && { template: "played", params: { matches: c.played } },
  ];
  return all.filter((r) => r !== false).slice(0, 3);
}
export const partOf = (minute: number): Part => (minute < 720 ? "morning" : minute < 1020 ? "afternoon" : "evening");

function firstDay(starts: Mask): number {
  let day = 0;
  while (dayBits(starts, day) === 0n) day++;
  return day;
}

/** Both ways round, so nobody has to remember who was named first. */
function lookup(pairs: Array<[string, string, number]>): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const [a, b, n] of pairs) for (const [x, y] of [[a, b], [b, a]] as const) out.set(x, (out.get(x) ?? new Map<string, number>()).set(y, n));
  return out;
}

type Point = { lat: number; lon: number };
const RAD = Math.PI / 180, EARTH_MILES = 3958.8, ROADS = 1.35, MPH = 25, PARKING = 4;
/** An estimate, and only ever shown rounded: straight line, bent by streets, at town speed. */
export function driveMinutes(a: Point, b: Point): number {
  const h = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  const miles = 2 * EARTH_MILES * Math.asin(Math.sqrt(h));
  return Math.max(5, Math.round((miles * ROADS / MPH * 60 + PARKING) / 5) * 5);
}
