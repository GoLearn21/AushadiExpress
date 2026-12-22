/** Blocking, reporting, leaving, and taking your data with you. */
import type { Ctx, PlayerCtx } from "../capability.js";

export type ReportCategory = "in_danger" | "threatened" | "harassed" | "unsafe_play" | "not_who_they_said" | "other";
/** Both directions, for good, and never explained to either. */
export async function block(_ctx: PlayerCtx, _otherId: string): Promise<void> { throw new Error("ticket 18"); }
export async function reportPlayer(_ctx: PlayerCtx, _r: { otherId: string; category: ReportCategory; matchId?: string | null }): Promise<void> { throw new Error("ticket 18"); }
/** Everyone these Players may never meet, in either direction. */
export async function blockedWith(_ctx: Ctx, _playerId: string): Promise<Set<string>> { throw new Error("ticket 18"); }
