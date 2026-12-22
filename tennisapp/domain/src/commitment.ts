/**
 * The commitment grade: does this player turn up to matches they agreed to play?
 *
 * Built from recorded events, never opinions (research/26, ADR-038). The public sees one earned
 * mark, "Reliable", and a match count. Misses are private to the player who made them. Repeat
 * no-shows pause a player; nobody is ever labelled unreliable, and a new player is simply new.
 */
export type Outcome =
  | "played"            // both agree it happened, including a retirement or running out of court
  | "cancelled"
  | "went_silent"       // accepted, then ignored the evening-before confirmation
  | "no_show"           // uncontested after 72 hours, or upheld
  | "not_their_doing"   // rain, closed court, injury, felt unsafe, opponent pulled out
  | "unresolved";       // nobody answered, or a dispute without clear evidence

export type CommitmentEvent = {
  atMs: number;
  /** One outcome per match: the same report delivered twice counts once. */
  matchId?: string;
  opponentId: string;
  outcome: Outcome;
  /** Required for `cancelled`. */
  noticeHours?: number;
};

export type CommitmentPolicy = {
  version: number;
  prior: { kept: number; missed: number };
  halfLifeDays: number;
  /** First rung whose `underHours` exceeds the notice applies. More notice than all: free. */
  ladder: Array<{ underHours: number; miss: number }>;
  silentMiss: number;
  noShowMiss: number;
  /** Credit for the 1st, 2nd, 3rd... kept match with one opponent inside the window. */
  repeatCredit: number[];
  repeatWindowDays: number;
  mark: { rate: number; earnAt: number; keepAt: number; minResults: number; minOpponents: number };
  pause: { noShows: number; withinDays: number };
};

/** Every number here is a judgement to be re-fitted on pilot data, not a finding. */
export const COMMITMENT_POLICY_V1: CommitmentPolicy = {
  version: 1,
  prior: { kept: 4, missed: 1 },
  halfLifeDays: 180,
  ladder: [{ underHours: 1, miss: 0.75 }, { underHours: 12, miss: 0.5 }],
  /** More than any cancellation they could have made instead, so telling someone always costs less. */
  silentMiss: 0.6,
  noShowMiss: 1,
  repeatCredit: [1, 1, 0.5, 0.25],
  repeatWindowDays: 180,
  mark: { rate: 0.8, earnAt: 0.8, keepAt: 0.7, minResults: 5, minOpponents: 3 },
  pause: { noShows: 2, withinDays: 365 },
};

export type Commitment = {
  standing: "new" | "building" | "reliable" | "paused";
  /** Public: matches played. */
  played: number;
  /** Expected show rate, 0..1. For matching only: never shown, never spoken. */
  expected: number;
  /** Private to the player themselves. */
  own: { kept: number; counted: number; noShows: number; weeksPlayedOfLast8: number };
  policyVersion: number;
};

const DAY = 86_400_000;

/** @param held whether the player already has the mark: it is easier to keep than to earn. */
export function assess(events: CommitmentEvent[], nowMs: number, held = false, policy = COMMITMENT_POLICY_V1): Commitment {
  let a = policy.prior.kept, b = policy.prior.missed;
  let played = 0, counted = 0, noShows = 0, recentNoShows = 0;
  const opponents = new Set<string>();
  const weeks = new Set<number>();
  const history = new Map<string, number[]>();

  const once = new Set<string>();
  const past = events.filter((e) => e.atMs <= nowMs).sort((x, y) => x.atMs - y.atMs);
  for (const e of past) {
    if (e.matchId !== undefined) { if (once.has(e.matchId)) continue; once.add(e.matchId); }
    // "Cancelling" after the start is not turning up.
    const outcome = e.outcome === "cancelled" && e.noticeHours !== undefined && e.noticeHours < 0 ? "no_show" : e.outcome;
    const ageDays = (nowMs - e.atMs) / DAY;
    const fresh = 0.5 ** (ageDays / policy.halfLifeDays);
    let miss = 0;
    switch (outcome) {
      case "played": {
        const before = (history.get(e.opponentId) ?? []).filter((t) => e.atMs - t <= policy.repeatWindowDays * DAY);
        history.set(e.opponentId, [...before, e.atMs]);
        a += fresh * policy.repeatCredit[Math.min(before.length, policy.repeatCredit.length - 1)]!;
        opponents.add(e.opponentId);
        played++; counted++;
        if (ageDays < 56) weeks.add(Math.floor(ageDays / 7));
        break;
      }
      case "cancelled":
        if (e.noticeHours === undefined || Number.isNaN(e.noticeHours)) throw new Error("a cancellation needs noticeHours");
        miss = policy.ladder.find((r) => e.noticeHours! < r.underHours)?.miss ?? 0;
        break;
      case "went_silent": miss = policy.silentMiss; break;
      case "no_show":
        miss = policy.noShowMiss; noShows++;
        if (ageDays <= policy.pause.withinDays) recentNoShows++;
        break;
      case "not_their_doing": case "unresolved": break;
    }
    if (miss > 0) { b += fresh * miss; counted++; }
  }

  const { mark, pause } = policy;
  const sure = chanceRateAtLeast(mark.rate, a, b);
  const enough = counted >= mark.minResults && opponents.size >= mark.minOpponents;
  const standing =
    recentNoShows >= pause.noShows ? "paused"
    : enough && sure >= (held ? mark.keepAt : mark.earnAt) ? "reliable"
    : played === 0 ? "new" : "building";

  return {
    standing, played, expected: a / (a + b),
    own: { kept: played, counted, noShows, weeksPlayedOfLast8: weeks.size },
    policyVersion: policy.version,
  };
}

/** P(true rate >= x) under Beta(a, b). */
export const chanceRateAtLeast = (x: number, a: number, b: number) => 1 - incompleteBeta(x, a, b);

/** Regularised incomplete beta by continued fraction (Lentz's method). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  const tiny = 1e-300;
  let c = 1, d = 1 / (1 - ((a + b) * x) / (a + 1)), f = d;
  for (let m = 1; m <= 300; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / ((1 + even * d) || tiny); c = (1 + even / c) || tiny; f *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / ((1 + odd * d) || tiny); c = (1 + odd / c) || tiny;
    const step = d * c; f *= step;
    if (Math.abs(step - 1) < 1e-12) break;
  }
  return front * f;
}

function logGamma(z: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  const t = z + 5.5 - (z + 0.5) * Math.log(z + 5.5);
  return -t + Math.log((2.5066282746310005 * g.reduce((s, k, i) => s + k / (z + 1 + i), 1.000000000190015)) / z);
}
