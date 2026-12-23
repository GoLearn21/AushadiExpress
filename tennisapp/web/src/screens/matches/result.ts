/** An agreed score: who won, the games, and then, last and quietly, that levels move overnight. */
import type { Ticket } from "@rally/domain/wire";
import type { App } from "../../app.js";
import { el } from "../../ui.js";
import { games, pathOf } from "./parts.js";

type Said = { words: string; report: import("@rally/domain/canon").ScoreReport };
/** What GET /v1/matches/:id/score answers. Everything from this Player's side. */
export type ScoreSoFar = { mine: Said | null; theirs: (Said & { seen: string }) | null; settled: { words: string; won: boolean | null; how: string } | null };

export const headline = (them: string, won: boolean | null) => (won === null ? `You played ${them}` : won ? `You beat ${them}` : `${them} won this one`);
/** The card, then the line about levels. Whatever is offered next goes between them. */
export function resultParts(t: Ticket, s: NonNullable<ScoreSoFar["settled"]>): HTMLElement[] {
  return [el("article", "card result", el("h2", "", headline(t.opponent.firstName, s.won)), games(s.words)), ...(s.won === null ? [] : [el("p", "hint levels", "Levels update overnight.")])];
}
export async function result(app: App, t: Ticket, signal: AbortSignal): Promise<HTMLElement[]> {
  const s = await app.api.get<ScoreSoFar>(`${pathOf(t.id)}/score`, signal).catch(() => null);
  return s?.settled ? resultParts(t, s.settled) : [];
}
