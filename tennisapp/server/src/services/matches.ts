/** A match from the ask to the court: asked, scheduled, confirmed by both, played, or called off. */
import type { Ctx, PlayerCtx } from "../capability.js";
import type { Job } from "../jobs.js";

export type Side = 0 | 1;
export type MatchRow = {
  id: string; market_id: string; a_id: string; b_id: string; facility_id: string; starts_at: Date; minutes: number; kind: "match" | "hit"; source: string;
  offer_id: string | null; state: "asked" | "declined" | "expired" | "scheduled" | "awaiting_countersign" | "disputed" | "confirmed" | "cancelled"; answer_by: Date;
  a_confirmed_at: Date | null; b_confirmed_at: Date | null; a_here_at: Date | null; b_here_at: Date | null; cancelled_by: Side | null; cancel_reason: string | null; closed_at: Date | null;
  result: unknown; resolution: string | null; rating_weight: number | null; rated_period: string | null; origin_req_id: string; created_at: Date;
};
export type CancelReason = "cant_make_it" | "rain" | "court_closed" | "injury" | "felt_unsafe";

/** Locks both people (in id order) and the match, and says which side the Player is. Refuses `not_found` for anyone else's match. */
export async function lockMatch(_ctx: PlayerCtx, _matchId: string): Promise<{ match: MatchRow; side: Side; themId: string }> { throw new Error("ticket 12"); }
export async function ask(_ctx: PlayerCtx, _a: { playerId: string; startsAt: Date; facilityId: string; source: "talk" | "offer" | "rematch"; kind?: "match" | "hit" }): Promise<{ matchId: string }> { throw new Error("ticket 11"); }
export async function accept(_ctx: PlayerCtx, _matchId: string): Promise<void> { throw new Error("ticket 11"); }
export async function decline(_ctx: PlayerCtx, _matchId: string): Promise<void> { throw new Error("ticket 11"); }
export async function cancel(_ctx: PlayerCtx, _matchId: string, _reason: CancelReason): Promise<void> { throw new Error("ticket 12"); }
export async function runningLate(_ctx: PlayerCtx, _matchId: string, _minutes: number | null): Promise<void> { throw new Error("ticket 12"); }
/** Everything between two people ends when one blocks the other, and neither is marked down. */
export async function endAllBetween(_ctx: Ctx, _oneId: string, _otherId: string): Promise<void> { throw new Error("ticket 18"); }
export const matchJobs: Job[] = [];
