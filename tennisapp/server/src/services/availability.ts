/** When people are free. Rules are wall-clock and weekly or for one date; masks are made here, never on a phone. */
import type { Mask } from "@rally/domain/availability";
import type { Ctx, PlayerCtx } from "../capability.js";
import type { Job } from "../jobs.js";

/** Wall-clock half hours in the Market's timezone. `date` is "2026-12-26". */
export type FreeWindow = { weekday: number; from: number; to: number } | { date: string; from: number; to: number };
export type Free = { free: Mask; preferred: Mask };

/** Everyone's next 21 days, counted from the Market's today. People with nothing saved are absent. */
export async function freeOf(_ctx: Ctx, _playerIds: string[], _timezone: string): Promise<Map<string, Free>> { throw new Error("ticket 07"); }
/** Adds times someone said out loud. A mask covering a weekday in all three weeks is a weekly rule. */
export async function addSpoken(_ctx: PlayerCtx, _mask: Mask): Promise<void> { throw new Error("ticket 07"); }
export const availabilityJobs: Job[] = [];
