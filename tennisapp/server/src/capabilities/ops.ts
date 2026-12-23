import { dayFromIso, toInstant } from "@rally/domain/zone";
import { z } from "zod";
import { capability, type OperatorCtx } from "../capability.js";
import type { RefusalCode } from "../refusal.js";
import * as feedback from "../services/feedback.js";
import * as metrics from "../services/metrics.js";
import { today } from "../services/ops.js";
import * as actions from "../services/ops/actions.js";
import * as people from "../services/ops/people.js";
import * as policy from "../services/ops/policy.js";

const id = z.string().min(1).max(64), marketId = id.optional(), at = z.iso.datetime({ offset: true }).transform((x) => new Date(x));
const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as [K, ...K[]];
const reqId = z.string().max(26).regex(/^[0-9A-HJKMNP-TV-Z]{26}$/).nullable().default(null), whole = z.number().int().min(0);
/** A moment, or a time picked off a clock on the wall there, "2026-12-26T10:00": a phone in another town can't be trusted to know which moment that is. */
const picked = z.iso.datetime({ offset: true, local: true });
const instant = (ctx: OperatorCtx, t: string) => (/(Z|[+-]\d\d:\d\d)$/.test(t) ? new Date(t) : toInstant(dayFromIso(t.slice(0, 10)), Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)), ctx.market.timezone));
const operator = { who: "operator", screen: "/operator" } as const;

/** Something the Operator does. `openedAt` is when they opened it, so the time it took is written down and never guessed. */
function action<S extends z.ZodRawShape>(a: { name: string; path: string; cause: string; refuses?: readonly RefusalCode[]; input: S; run(ctx: OperatorCtx, x: z.output<z.ZodObject<S>>): Promise<actions.Done> }) {
  return capability({ ...operator, name: a.name, method: "POST", path: `/v1/operator/${a.path}`, refuses: a.refuses ?? [], input: z.object({ ...a.input, openedAt: at, marketId }),
    run: async (ctx, input) => {
      const { openedAt, marketId: _, ...x } = input as { openedAt: Date; marketId?: string };
      const { about, answer } = await a.run(ctx, x as z.output<z.ZodObject<S>>);
      await actions.spent(ctx, { capability: a.name, cause: a.cause, openedAt }, about);
      return answer;
    } });
}

const games = whole.max(20), sets = z.array(z.tuple([games, games])).min(1).max(5);
/** From side a, as the queue gives it. */
const score = z.discriminatedUnion("outcome", [z.object({ outcome: z.literal("completed"), sets }), z.object({ outcome: z.literal("unfinished"), sets }),
  z.object({ outcome: z.literal("retired"), sets, side: z.union([z.literal(0), z.literal(1)]) })]);
const court = { name: z.string().trim().min(1).max(60).optional(), meetAt: z.string().trim().min(1).max(80).optional(), hasLights: z.boolean().optional(),
  surface: z.enum(feedback.CORRECTIONS.surface).optional(), limitMinutes: z.number().int().min(30).max(240).nullable().optional(), active: z.boolean().optional() };
const correction = <F extends keyof typeof feedback.CORRECTIONS>(field: F) => z.object({ id, field: z.literal(field), value: z.enum(feedback.CORRECTIONS[field]) });
const line = z.string().trim().min(1).max(500);

export default [
  capability({ ...operator, name: "operator_today", method: "GET", path: "/v1/operator/today", input: z.object({ marketId }), run: today }),
  capability({ ...operator, name: "operator_market", method: "GET", path: "/v1/operator/market", input: z.object({ marketId }), run: people.marketPage }),
  capability({ ...operator, name: "find_player", method: "GET", path: "/v1/operator/players", input: z.object({ marketId, name: z.string().trim().max(24).default("") }), run: people.find }),
  capability({ ...operator, name: "operator_player", method: "GET", path: "/v1/operator/player/:id", refuses: ["not_found"], input: z.object({ id, marketId, before: at.nullable().default(null) }), run: people.player }),
  capability({ ...operator, name: "open_contact", method: "POST", path: "/v1/operator/player/:id/contact", refuses: ["not_found"], input: z.object({ id, marketId }), run: people.contact }),

  action({ name: "rule_dispute", path: "disputes/:id/rule", cause: "score_dispute", refuses: ["not_found", "already_done", "impossible_score"], input: { id, score: score.nullable() }, run: actions.ruleDispute }),
  action({ name: "rule_no_show", path: "no-shows/:id/rule", cause: "no_show", refuses: ["not_found", "already_done"], input: { id, playerId: id, counts: z.boolean() }, run: actions.ruleNoShow }),
  action({ name: "close_report", path: "reports/:id/close", cause: "report", refuses: ["not_found", "already_done", "unavailable"], input: { id, outcome: z.enum(actions.OUTCOMES) }, run: actions.closeReport }),
  action({ name: "pause_player", path: "player/:id/pause", cause: "pause", refuses: ["not_found", "already_done"], input: { id, paused: z.boolean() }, run: actions.pausePlayer }),
  action({ name: "force_match", path: "matches", cause: "match_by_hand", refuses: ["not_found", "cant_pair", "too_often"],
    input: { askerId: id, otherId: id, startsAt: picked, facilityId: id, kind: z.enum(["match", "hit"]).default("match"), bothAgreed: z.boolean() }, run: (ctx, x) => actions.forceMatch(ctx, { ...x, startsAt: instant(ctx, x.startsAt) }) }),
  action({ name: "edit_court", path: "courts/:id", cause: "court", refuses: ["not_found"], input: { id, change: z.object(court).refine((c) => Object.values(c).some((v) => v !== undefined), "nothing to change") }, run: (ctx, x) => actions.editCourt(ctx, x.id, x.change) }),
  action({ name: "settle_correction", path: "corrections/:id", cause: "court", refuses: ["already_done"], input: { id, use: z.boolean() }, run: actions.settleCorrection }),
  action({ name: "set_market", path: "market", cause: "settings", input: { autoOffers: z.boolean(), reviewOneIn: z.number().int().min(1).max(1000) }, run: actions.setMarket }),
  action({ name: "handle_feedback", path: "feedback/:id/handled", cause: "feedback", refuses: ["already_done"], input: { id }, run: actions.handleFeedback }),

  capability({ ...operator, name: "get_policy", method: "GET", path: "/v1/operator/policy", input: z.object({ marketId }), run: policy.getPolicy }),
  action({ name: "publish_policy", path: "policy", cause: "policy", refuses: ["policy_changed", "bad_input"], input: { basedOn: whole, doc: z.record(z.string(), z.unknown()), from: picked.nullable().default(null) }, run: (ctx, x) => policy.publish(ctx, { ...x, from: x.from === null ? null : instant(ctx, x.from) }) }),
  action({ name: "roll_back_policy", path: "policy/rollback", cause: "policy", refuses: ["policy_changed", "not_found"], input: { basedOn: whole, to: whole }, run: policy.rollBack }),

  capability({ ...operator, name: "get_metrics", method: "GET", path: "/v1/operator/metrics", input: z.object({ marketId }), run: metrics.metrics }),
  action({ name: "create_experiment", path: "experiments", cause: "experiment", refuses: ["too_few_markets", "experiment_running", "already_done"],
    input: { key: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/), arms: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,19}$/)).min(2).max(4).refine((a) => new Set(a).size === a.length, "each arm needs its own name"), startsAt: picked, endsAt: picked }, run: (ctx, x) => metrics.createExperiment(ctx, { ...x, startsAt: instant(ctx, x.startsAt), endsAt: instant(ctx, x.endsAt) }) }),
  capability({ ...operator, name: "get_learnings", method: "GET", path: "/v1/operator/learnings", input: z.object({ marketId }), run: metrics.learnings }),
  action({ name: "add_learning", path: "learnings", cause: "learning", input: { question: line, policyBefore: whole, policyAfter: whole, n: whole, effect: line, decision: line, savedQuery: z.string().trim().min(1).max(4000) }, run: metrics.addLearning }),

  capability({ name: "give_feedback", method: "POST", path: "/v1/feedback", who: "player", screen: "/me", refuses: ["too_often"],
    input: z.object({ category: z.enum(keys(feedback.FEEDBACK)), screen: z.enum(feedback.SCREENS), aboutReqId: reqId }), run: feedback.give }),
  capability({ name: "correct_court", method: "POST", path: "/v1/courts/:id/correction", who: "player", screen: "/match", refuses: ["not_found", "too_often"],
    input: z.discriminatedUnion("field", [correction("has_lights"), correction("surface"), correction("limit_minutes"), correction("closed")]), run: feedback.correctCourt }),
  // Sent by a phone in trouble, so anything it can't say properly is left out and not refused.
  capability({ name: "oops", method: "POST", path: "/v1/oops", who: "anyone", screen: "none", refuses: ["too_often"],
    input: z.object({ message: z.string().min(1).max(300), build: z.string().max(40).default("unknown"), screen: z.enum(feedback.SCREENS).catch("other"), reqId: reqId.catch(null) }), run: feedback.oops }),
];
