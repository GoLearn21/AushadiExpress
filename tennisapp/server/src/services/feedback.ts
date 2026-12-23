/** What Players tell us about Rally itself, by tapping: something's off, a court is wrong, or the app broke. */
import { ulid } from "ulid";
import { spend, type Ctx, type PlayerCtx } from "../capability.js";
import { emit } from "../events.js";
import { refuse } from "../refusal.js";

/** Drawn as chips, in this order. */
export const FEEDBACK = {
  not_working: "It isn't working", confusing: "I don't get this", wrong_info: "Something here is wrong", bad_match: "Not a good match for me", didnt_understand: "Rally didn't understand me", other: "Something else",
} as const;
export type FeedbackId = keyof typeof FEEDBACK;
export const SCREENS = ["/", "/welcome", "/me", "/times", "/hold", "/offer", "/matches", "/match", "/messages", "/invite", "/operator", "other"] as const;
type Screen = (typeof SCREENS)[number];

export async function give(ctx: PlayerCtx, f: { category: FeedbackId; screen: Screen; aboutReqId: string | null }): Promise<{ say: string }> {
  await spend(ctx, ctx.playerId, "feedback");
  await ctx.sql`insert into feedback ${ctx.sql({ id: ulid(), market_id: ctx.marketId, player_id: ctx.playerId, category: f.category, screen: f.screen, about_req_id: f.aboutReqId, created_at: ctx.now })}`;
  await emit(ctx, "feedback_given", { category: f.category, screen: f.screen });
  return { say: "Thanks. A person will look at this." };
}

/** What a Player can say about a court, and nothing else. Kept as words in `court_correction.value`. */
export const CORRECTIONS = { has_lights: ["yes", "no"], surface: ["hard", "clay", "grass", "carpet"], limit_minutes: ["none", "60", "90", "120"], closed: ["yes", "no"] } as const;
export type Correction = { [F in keyof typeof CORRECTIONS]: { field: F; value: (typeof CORRECTIONS)[F][number] } }[keyof typeof CORRECTIONS];

export async function correctCourt(ctx: PlayerCtx, { id, field, value }: { id: string } & Correction): Promise<{ say: string }> {
  await spend(ctx, ctx.playerId, "feedback");
  const made = await ctx.sql`insert into court_correction (id, facility_id, player_id, field, value, created_at)
    select ${ulid()}, id, ${ctx.playerId}, ${field}, ${value}, ${ctx.now} from facility where id = ${id} and market_id = ${ctx.marketId} returning 1`;
  if (!made.length) refuse("not_found");
  return { say: "Thanks. A person will check it." };
}

const EMAIL = /[^\s@"'<>()]+(?:@|%40)[^\s@"'<>()]+/gi, NUMBER = /\+?\(?\d[\d\s().-]{5,}\d/g;
/** Error text is written by software, but it can quote what someone typed. */
const scrub = (text: string) => text.replace(EMAIL, "[email]").replace(NUMBER, (x) => (x.replace(/\D/g, "").length >= 7 ? "[number]" : x));

export async function oops(ctx: Ctx, e: { message: string; build: string; screen: Screen; reqId: string | null }): Promise<void> {
  await spend(ctx, "everyone", "oops");
  await ctx.sql`insert into client_error ${ctx.sql({ id: ulid(), message: scrub(e.message), build: e.build, screen: e.screen, about_req_id: e.reqId, at: ctx.now })}`;
}
