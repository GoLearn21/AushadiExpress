/** What a score means: whether it is one anybody could have played, who won, and what it counts for. */
import type { ScoreReport, Side } from "./canon.js";

type Sets = ReadonlyArray<readonly [number, number]>;
const setsWon = (sets: Sets, side: Side) => sets.filter((s) => s[side] > s[1 - side]!).length;

/** Loose about formats (short sets, pro sets, a tie-break for the third) and strict about nonsense. */
export function plausible(r: ScoreReport): boolean {
  if (r.outcome === "walkover" || r.outcome === "double_default") return true;
  if (r.sets.length < 1 || r.sets.length > 5 || !r.sets.flat().every((g) => Number.isInteger(g) && g >= 0 && g <= 20)) return false;
  if (r.outcome !== "completed") return true;
  // A deciding tie-break may be written 1-0; every other set takes at least four games to win.
  const over = ([a, b]: readonly [number, number], i: number) => a !== b && (Math.max(a, b) >= 4 || (i > 0 && i === r.sets.length - 1 && a + b === 1));
  return r.sets.every(over) && winner(r) !== null;
}

export function winner(r: ScoreReport): Side | null {
  switch (r.outcome) {
    case "completed": { const a = setsWon(r.sets, 0), b = setsWon(r.sets, 1); return a === b ? null : a > b ? 0 : 1; }
    case "retired": case "walkover": return r.side === 0 ? 1 : 0;
    case "unfinished": case "double_default": return null;
  }
}

/** A retirement is a played match. Nobody's level moves for a match that didn't happen or didn't finish. */
export const ratingWeight = (r: ScoreReport): 0 | 1 => (r.outcome === "completed" || r.outcome === "retired" ? 1 : 0);

/** "6–4, 3–6, 10–7", from one side. */
export function scoreWords(r: ScoreReport, side: Side): string {
  if (r.outcome === "walkover" || r.outcome === "double_default") return "Not played";
  const sets = r.sets.map((s) => `${s[side]}–${s[1 - side]}`).join(", ");
  return r.outcome === "unfinished" ? `${sets}, unfinished` : r.outcome === "retired" ? `${sets}, ${r.side === side ? "you" : "they"} stopped early` : sets;
}
