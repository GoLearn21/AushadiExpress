/** The commitment grade from recorded outcomes (ADR-038). Only a Player's own misses are ever returned to them. */
import type { Commitment, Outcome } from "@rally/domain/commitment";
import type { Ctx } from "../capability.js";

/** Writes what happened for one Player in one match, replacing any earlier outcome for it, and re-derives the mark and any pause. */
export async function recordOutcome(_ctx: Ctx, _o: { playerId: string; opponentId: string; matchId: string; outcome: Outcome; noticeHours?: number; saidBy: "both" | "clock" | "operator" | string; at: Date }): Promise<void> { throw new Error("ticket 29"); }
export async function commitmentOf(_ctx: Ctx, _playerIds: string[]): Promise<Map<string, Commitment>> { throw new Error("ticket 29"); }
