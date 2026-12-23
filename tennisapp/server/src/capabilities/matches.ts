import { z } from "zod";
import { capability, type PlayerCtx } from "../capability.js";
import * as matches from "../services/matches.js";

const id = z.string().max(64), one = z.object({ id });
const startsAt = z.iso.datetime({ offset: true }).transform((x) => new Date(x)), kind = z.enum(["match", "hit"]).default("match");
const REASONS = ["cant_make_it", "rain", "court_closed", "injury", "felt_unsafe"] as const satisfies readonly matches.CancelReason[];
/** Every change answers with the Ticket as it now is, so the screen never has to ask again. */
const then = <T extends { id: string }>(act: (ctx: PlayerCtx, x: T) => Promise<void>) => async (ctx: PlayerCtx, x: T) => { await act(ctx, x); return matches.ticket(ctx, x.id); };
const at = { method: "POST", who: "player", screen: "/match" } as const;

export default [
  capability({ name: "list_matches", method: "GET", path: "/v1/matches", who: "player", screen: "/matches", input: z.object({}), run: matches.list }),
  capability({ name: "get_match", method: "GET", path: "/v1/matches/:id", who: "player", screen: "/match", refuses: ["not_found"], input: one, run: (ctx, x) => matches.ticket(ctx, x.id) }),
  capability({ name: "times_that_work", method: "GET", path: "/v1/matches/:id/times", who: "player", screen: "/match", refuses: ["not_found"], input: one, run: (ctx, x) => matches.timesThatWork(ctx, x.id) }),
  capability({ ...at, name: "ask_again", path: "/v1/matches/:id/again", refuses: ["not_found", "not_yet", "paused", "already_done", "time_gone", "busy_then", "too_often"],
    input: z.object({ id, startsAt, facilityId: id.nullable().default(null), kind }), run: matches.askAgain }),
  capability({ ...at, name: "accept_ask", path: "/v1/matches/:id/accept", refuses: ["not_found", "not_your_turn", "too_late", "already_done", "time_gone", "busy_then", "paused"], input: one, run: then((ctx, x) => matches.accept(ctx, x.id)) }),
  capability({ ...at, name: "decline_ask", path: "/v1/matches/:id/decline", refuses: ["not_found", "not_your_turn", "too_late", "already_done", "time_gone"], input: one, run: then((ctx, x) => matches.decline(ctx, x.id)) }),
  capability({ ...at, name: "confirm_match", path: "/v1/matches/:id/confirm", refuses: ["not_found", "not_yet", "too_late", "already_done", "photo_first"], input: one, run: then((ctx, x) => matches.confirm(ctx, x.id)) }),
  capability({ ...at, name: "cancel_match", path: "/v1/matches/:id/cancel", refuses: ["not_found", "not_your_turn", "too_late", "already_done"],
    input: z.object({ id, reason: z.enum(REASONS).default("cant_make_it") }), run: then((ctx, x) => matches.cancel(ctx, x.id, x.reason)) }),
  capability({ ...at, name: "running_late", path: "/v1/matches/:id/late", refuses: ["not_found", "not_yet", "too_late", "already_done", "too_often"],
    input: z.object({ id, minutes: z.number().int().min(1).max(120).nullable().default(null) }), run: then((ctx, x) => matches.runningLate(ctx, x.id, x.minutes)) }),
  capability({ ...at, name: "im_here", path: "/v1/matches/:id/here", refuses: ["not_found", "not_yet", "too_late", "already_done"], input: one, run: then((ctx, x) => matches.here(ctx, x.id)) }),
  capability({ ...at, name: "move_court", path: "/v1/matches/:id/move-court", refuses: ["not_found", "not_yet", "too_late", "already_done", "no_other_court"], input: z.object({ id, from: id }), run: then((ctx, x) => matches.moveCourt(ctx, x.id, x.from)) }),
  capability({ ...at, name: "report_no_show", path: "/v1/matches/:id/no-show", refuses: ["not_found", "not_yet", "too_late", "already_done"], input: one, run: then((ctx, x) => matches.reportNoShow(ctx, x.id)) }),
  capability({ ...at, name: "contest_no_show", path: "/v1/matches/:id/contest", refuses: ["not_found", "too_late", "already_done"], input: one, run: then((ctx, x) => matches.contest(ctx, x.id)) }),
  capability({ ...at, name: "propose_time", path: "/v1/matches/:id/reschedule", refuses: ["not_found", "not_yet", "too_late", "already_done", "not_your_turn", "time_gone", "busy_then"],
    input: z.object({ id, startsAt }), run: then((ctx, x) => matches.proposeTime(ctx, x.id, x.startsAt)) }),
  capability({ ...at, name: "answer_time", path: "/v1/matches/:id/reschedule/answer", refuses: ["not_found", "already_done", "not_your_turn", "time_gone", "busy_then"],
    input: z.object({ id, answer: z.enum(["accept", "decline"]) }), run: then((ctx, x) => matches.answerTime(ctx, x.id, x.answer === "accept")) }),
];
