import { z } from "zod";
import { capability } from "../capability.js";
import * as scores from "../services/scores.js";

const id = z.string().max(64), games = z.number().int().min(0).max(20);
const sets = z.array(z.tuple([games, games])).min(1).max(5);
const feel = z.enum(["tougher", "same", "easier"]).optional();
/** From the reporter's side: their own games first. Not turning up is `no_show`, never a score. */
const mine = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("completed"), sets }),
  z.object({ outcome: z.literal("unfinished"), sets }),
  z.object({ outcome: z.literal("retired"), sets, whoStopped: z.enum(["me", "them"]) }),
]);

export default [
  capability({ name: "get_score", method: "GET", path: "/v1/matches/:id/score", who: "player", screen: "/match/:id", refuses: ["not_found"], input: z.object({ id }), run: (ctx, x) => scores.read(ctx, x.id) }),
  capability({ name: "report_score", method: "POST", path: "/v1/matches/:id/score", who: "player", screen: "/match/:id", refuses: ["not_yet", "already_done", "impossible_score", "score_reversed", "no_score_needed"],
    input: z.object({ id, score: mine, feel, sure: z.boolean().optional() }),
    run: (ctx, { id: matchId, score, ...rest }) => scores.report(ctx, { matchId, ...rest,
      // Sides are the reporter's here too: 0 is me. The service turns the whole report round.
      mine: score.outcome === "retired" ? { outcome: "retired", sets: score.sets, side: score.whoStopped === "me" ? 0 : 1 } : score }) }),
  capability({ name: "agree_score", method: "POST", path: "/v1/matches/:id/score/agree", who: "player", screen: "/match/:id", refuses: ["score_changed", "not_your_turn", "already_done"],
    input: z.object({ id, seen: z.string().length(64).regex(/^[0-9a-f]+$/), feel }), run: (ctx, { id: matchId, ...rest }) => scores.agree(ctx, { matchId, ...rest }) }),
];
