import { z } from "zod";
import { capability } from "../capability.js";
import * as offers from "../services/offers.js";

const id = z.string().max(64), one = z.object({ id });
const reasons = Object.keys(offers.DECLINE_REASONS) as [offers.DeclineReason, ...offers.DeclineReason[]];

export default [
  capability({ name: "get_hold", method: "GET", path: "/v1/hold", who: "player", screen: "/hold", input: z.object({}), run: offers.hold }),
  capability({ name: "hold_seen", method: "POST", path: "/v1/hold/seen", who: "player", screen: "/hold", input: z.object({}), run: offers.holdSeen }),
  capability({ name: "get_offer", method: "GET", path: "/v1/offer", who: "player", screen: "/offer", input: z.object({}), run: offers.nextOffer }),
  capability({ name: "offer_seen", method: "POST", path: "/v1/offer/:id/seen", who: "player", screen: "/offer", refuses: ["not_found"], input: one, run: offers.offerSeen }),
  capability({ name: "accept_offer", method: "POST", path: "/v1/offer/:id/accept", who: "player", screen: "/offer", refuses: ["not_found", "offer_gone", "already_done", "busy_then", "time_gone", "paused", "too_often"],
    input: one.extend({ kind: z.enum(["match", "hit"]).default("match") }), run: offers.acceptOffer }),
  capability({ name: "decline_offer", method: "POST", path: "/v1/offer/:id/decline", who: "player", screen: "/offer", refuses: ["not_found", "already_done"],
    input: one.extend({ reason: z.enum(reasons).nullable().default(null) }), run: offers.declineOffer }),

  capability({ name: "run_pass", method: "POST", path: "/v1/operator/pass", who: "operator", screen: "/operator", input: z.object({ marketId: id.optional() }), run: offers.runPass }),
  capability({ name: "get_pass", method: "GET", path: "/v1/operator/pass/:id", who: "operator", screen: "/operator", refuses: ["not_found"], input: one.extend({ marketId: id.optional() }), run: offers.getPass }),
  capability({ name: "release_offers", method: "POST", path: "/v1/operator/offers/release", who: "operator", screen: "/operator", input: z.object({ ids: z.array(id).min(1).max(500), marketId: id.optional() }), run: offers.release }),
  capability({ name: "reject_offer", method: "POST", path: "/v1/operator/offers/reject", who: "operator", screen: "/operator", refuses: ["already_done"], input: one.extend({ marketId: id.optional() }), run: offers.reject }),
];
