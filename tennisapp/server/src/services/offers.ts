/** Who could play whom: the pool a search ranks, the Matcher's passes, Offers and The Hold. */
import type { Court, Player, Seeker } from "@rally/domain/match";
import type { Ctx, Market, PlayerCtx } from "../capability.js";
import type { Job } from "../jobs.js";

/** Everything `rank` needs for one Player. Blocked and paused people are never in it. */
export type Pool = { seeker: Seeker; players: Player[]; courts: Court[]; lightAtMinute: number; darkAtMinute: number };
export async function poolFor(_ctx: Ctx, _playerId: string, _market: Market): Promise<Pool> { throw new Error("ticket 08"); }
export type LiveOffer = { id: string; candidateId: string; facilityId: string; startsAt: Date; answerBy: Date };
export async function liveOffer(_ctx: PlayerCtx): Promise<LiveOffer | null> { throw new Error("ticket 11"); }
/** "Tell me when someone fits": remembered as real dates, or null for any time they're free. */
export async function keepLooking(_ctx: PlayerCtx, _windows: Array<{ date: string; from: number; to: number }> | null): Promise<void> { throw new Error("ticket 10"); }
/** Marks a live Offer to this Player about this candidate as answered. Does nothing if there is none. */
export async function settleOffer(_ctx: Ctx, _seekerId: string, _candidateId: string, _how: "accepted" | "declined", _reason?: string): Promise<string | null> { throw new Error("ticket 11"); }
/** The Matcher should look again soon for someone who has just lost a match through no fault of theirs. */
export async function lookAgain(_ctx: Ctx, _playerId: string): Promise<void> { throw new Error("ticket 11"); }
export const offerJobs: Job[] = [];
