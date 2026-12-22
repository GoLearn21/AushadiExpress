/** What the score was, agreed by both. Agreement is equal fingerprints; disagreement goes to a person. */
import type { ScoreReport } from "@rally/domain/canon";
import type { PlayerCtx } from "../capability.js";
import type { Job } from "../jobs.js";

/** `mine` is from the reporter's own side: their games first. The server turns it match-absolute. */
export async function report(_ctx: PlayerCtx, _s: { matchId: string; mine: ScoreReport; feel?: "tougher" | "same" | "easier" }): Promise<{ state: "awaiting_countersign" | "confirmed" | "disputed" }> { throw new Error("ticket 13"); }
export const scoreJobs: Job[] = [];
