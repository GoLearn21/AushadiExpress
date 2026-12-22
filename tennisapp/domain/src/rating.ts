/**
 * Bands, the Glicko-2 rating behind them, and what may be shown. Ported from the Kotlin reference
 * (Rating.kt): both suites read fixtures/rating/v1.json. Results inside one nightly Rating period are
 * simultaneous, so the order they arrive in cannot change anything (ADR-023).
 */
export type Glicko = { mu: number; phi: number; sigma: number };

/** Described by how someone plays: people misjudge numbers but recognise their own game. */
export const BANDS = {
  rusty: { label: "Rusty", level: 2.5, blurb: "I can rally a few balls but points end quickly. Coming back after a long break." },
  steady: { label: "Steady", level: 3.0, blurb: "I keep the ball in play and can serve underhand or over. Doubles is more fun than singles." },
  solid: { label: "Solid", level: 3.5, blurb: "I hold rallies, place shots on purpose, and my second serve mostly goes in." },
  sharp: { label: "Sharp", level: 4.0, blurb: "I construct points, hit with spin, and can attack a short ball." },
  match_tough: { label: "Match-tough", level: 4.5, blurb: "I play regularly, hit with pace and margin, and close out tight sets." },
} as const;
export type Band = keyof typeof BANDS;
export const YEARS_AWAY = { none: "I play now", under_two: "Under two years", two_to_five: "Two to five years", over_five: "More than five years" } as const;
export type YearsAway = keyof typeof YEARS_AWAY;

/** People remember the player they were. Easier first matches cost less than a bad one. */
const RUST: Record<YearsAway, number> = { none: 0.1, under_two: 0.2, two_to_five: 0.35, over_five: 0.5 };
const FLOOR = 2, CEILING = 5.5;

export function seed(band: Band, yearsAway: YearsAway, declaredLevel: number | null): Glicko {
  const said = declaredLevel ?? BANDS[band].level;
  // A stated NTRP says more than a card, but it is still their own word.
  return { mu: Math.min(CEILING, Math.max(FLOOR, said - RUST[yearsAway])), phi: declaredLevel === null ? 0.9 : 0.7, sigma: 0.06 };
}
export const bandFor = (level: number): Band =>
  (Object.keys(BANDS) as Band[]).reduce((x, y) => (Math.abs(BANDS[y].level - level) < Math.abs(BANDS[x].level - level) ? y : x));

export type DisplayPolicy = { maxPhi: number; halfWidth: number; floor: number; ceiling: number };
/** While we are unsure there is no single number in here, so no screen can show one. */
export type RatingDisplay =
  | { sure: false; from: number; to: number }
  | { sure: true; level: number; from: number; to: number };
export function display(r: Glicko, p: DisplayPolicy): RatingDisplay {
  const half = Math.min(1.96 * r.phi, p.halfWidth), one = (x: number) => Math.round(x * 10) / 10;
  const mu = Math.min(p.ceiling, Math.max(p.floor, r.mu));
  const range = { from: one(Math.max(p.floor, mu - half)), to: one(Math.min(p.ceiling, mu + half)) };
  return r.phi > p.maxPhi ? { sure: false, ...range } : { sure: true, level: one(mu), ...range };
}

const SCALE = 173.7178, ELO_PER_NTRP = 350, CENTRE = 3, TAU = 0.5, EPS = 1e-6;
const toMu = (v: number) => ((v - CENTRE) * ELO_PER_NTRP) / SCALE;
const fromMu = (v: number) => (v * SCALE) / ELO_PER_NTRP + CENTRE;
const toPhi = (v: number) => (v * ELO_PER_NTRP) / SCALE;
const fromPhi = (v: number) => (v * SCALE) / ELO_PER_NTRP;
const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));

export type PeriodResult = { opponent: Glicko; score: 0 | 0.5 | 1 };

/** One Rating period. With no results, only the uncertainty grows. */
export function update(player: Glicko, results: PeriodResult[]): Glicko {
  for (const x of [player, ...results.map((r) => r.opponent)]) if (!(x.phi > 0 && x.sigma > 0 && Number.isFinite(x.mu))) throw new Error("not a rating");
  const mu = toMu(player.mu), phi = toPhi(player.phi), { sigma } = player;
  if (results.length === 0) return { ...player, phi: fromPhi(Math.hypot(phi, sigma)) };
  // Sorted, so adding the same numbers in another order cannot change the last digit.
  const terms = results.map(({ opponent: o, score }) => {
    const gj = g(toPhi(o.phi)), e = 1 / (1 + Math.exp(-gj * (mu - toMu(o.mu))));
    return { info: gj * gj * e * (1 - e), pull: gj * (score - e) };
  }).sort((x, y) => x.info - y.info || x.pull - y.pull);
  const v = 1 / terms.reduce((s, t) => s + t.info, 0), pull = terms.reduce((s, t) => s + t.pull, 0);
  const s2 = newSigma(phi, v, v * pull, sigma);
  const star = Math.hypot(phi, s2), next = 1 / Math.sqrt(1 / (star * star) + 1 / v);
  return { mu: fromMu(mu + next * next * pull), phi: fromPhi(next), sigma: s2 };
}

/** Glickman's published procedure (Illinois root finding). */
function newSigma(phi: number, v: number, delta: number, sigma: number): number {
  const a = Math.log(sigma * sigma), p2 = phi * phi, d2 = delta * delta;
  const f = (x: number) => { const ex = Math.exp(x); return (ex * (d2 - p2 - v - ex)) / (2 * (p2 + v + ex) ** 2) - (x - a) / (TAU * TAU); };
  let lo = a, hi: number;
  if (d2 > p2 + v) hi = Math.log(d2 - p2 - v);
  else { let k = 1; while (f(a - k * TAU) < 0) k++; hi = a - k * TAU; }
  let fLo = f(lo), fHi = f(hi);
  for (let i = 0; Math.abs(hi - lo) > EPS && i < 200; i++) {
    const mid = lo + ((lo - hi) * fLo) / (fHi - fLo), fMid = f(mid);
    if (fMid * fHi <= 0) { lo = hi; fLo = fHi; } else fLo /= 2;
    hi = mid; fHi = fMid;
  }
  return Math.exp(lo / 2);
}
