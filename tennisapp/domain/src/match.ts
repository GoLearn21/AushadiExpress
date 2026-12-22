/**
 * Ranks who to offer, and says why. Weights, bands and exclusions follow the Kotlin reference
 * (MatchFit.kt). The voice layer never ranks anything: it reads out what this returns.
 */
import { contiguous, dayOf, minuteOf, slots, type Mask } from "./availability.js";
import type { Commitment } from "./commitment.js";

export type Rating = { mu: number; phi: number; matchesCounted: number };

export type Player = {
  id: string;
  firstName: string;
  rating: Rating;
  free: Mask;
  preferred: Mask;
  commitment: Commitment;
  /** Facility to facility, never home to home. */
  travelMinutes: number;
  courtId: string;
  matchesTogetherLast90Days: number;
  blocked?: boolean;
};

export type Court = { id: string; name: string; hasLights: boolean };

export type Seeker = { rating: Rating; free: Mask; preferred: Mask };

export type FindRequest = {
  /** Slots the person asked for out loud. Null means "any time I'm free". */
  asked: Mask | null;
  maxTravelMinutes: number;
  slotsNeeded: number;
  /** Minutes after midnight when unlit courts become unplayable. */
  darkAtMinute: number;
  nowSlot: number;
};

export type Offer = {
  player: Player;
  court: Court;
  slot: number;
  score: number;
  levelGap: number;
};

const PLACEMENT_MATCHES = 3;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function rank(seeker: Seeker, players: Player[], courts: Map<string, Court>, req: FindRequest): Offer[] {
  const placed = seeker.rating.matchesCounted >= PLACEMENT_MATCHES;
  const [lo, hi] = placed ? [-0.25, 0.75] : [-0.75, 0.25];
  const maxGap = placed ? 2 : 1;
  // Someone who names a time is free then, whatever their saved availability says.
  const mine = req.asked ?? seeker.free;

  const offers: Offer[] = [];
  for (const p of players) {
    if (p.blocked || p.commitment.standing === "paused") continue;
    const gap = p.rating.mu - seeker.rating.mu;
    if (Math.abs(gap) > maxGap || p.travelMinutes > req.maxTravelMinutes) continue;
    const court = courts.get(p.courtId);
    if (!court) continue;

    const playable = (s: number) =>
      s > req.nowSlot && (court.hasLights || minuteOf(s) + req.slotsNeeded * 30 <= req.darkAtMinute);
    const feasible = slots(contiguous(mine & p.free, req.slotsNeeded)).filter(playable);
    if (feasible.length === 0) continue;
    const both = slots(contiguous((req.asked ?? seeker.preferred) & p.preferred, req.slotsNeeded)).filter(playable);

    const centre = (lo + hi) / 2;
    const sigma = Math.max(0.25, Math.hypot(seeker.rating.phi, p.rating.phi));
    const skill = Math.exp(-((gap - centre) ** 2) / (2 * sigma * sigma));
    const time = both.length ? 1 : 0.55;
    const travel = 1 - clamp(p.travelMinutes / req.maxTravelMinutes);
    const novelty = 1 / (1 + 0.4 * p.matchesTogetherLast90Days);
    const score = 0.35 * skill + 0.3 * time + 0.15 * travel + 0.12 * clamp((p.commitment.expected - 0.5) / 0.5) + 0.08 * novelty;

    offers.push({ player: p, court, slot: bestSlot(both.length ? both : feasible), score, levelGap: gap });
  }
  return offers.sort((x, y) => y.score - x.score || x.player.id.localeCompare(y.player.id));
}

/** Earliest day, and on that day a start on the hour if there is one: easier to say and remember. */
function bestSlot(candidates: number[]): number {
  const day = dayOf(candidates[0]!);
  const sameDay = candidates.filter((s) => dayOf(s) === day);
  return sameDay.find((s) => minuteOf(s) % 60 === 0) ?? sameDay[0]!;
}
