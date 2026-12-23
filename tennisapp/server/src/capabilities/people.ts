import { z } from "zod";
import { BANDS, YEARS_AWAY, type Band, type YearsAway } from "@rally/domain/rating";
import { capability } from "../capability.js";
import * as people from "../services/people.js";

const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as [K, ...K[]];
/** One word or two, letters only: a first name is not a message. */
export const firstName = z.string().trim().min(1).max(24).regex(/^\p{L}[\p{L}'’\- ]*$/u);

const id = z.string().max(64);
const level = {
  band: z.enum(keys<Band>(BANDS)).nullable().default(null), declaredLevel: z.number().min(1.5).max(6).nullable().default(null),
  yearsAway: z.enum(keys<YearsAway>(YEARS_AWAY)).default("none"),
};
const saysLevel = (x: { band: Band | null; declaredLevel: number | null }) => x.band !== null || x.declaredLevel !== null;

export default [
  capability({ name: "get_places", method: "GET", path: "/v1/places", who: "anyone", screen: "/welcome", input: z.object({}), run: people.places }),
  capability({
    name: "join", method: "POST", path: "/v1/join", who: "signed_in", screen: "/welcome", refuses: ["adults_only", "already_joined", "not_found"],
    input: z.object({
      marketId: id, homeFacilityId: id, firstName, adult: z.boolean(), ...level, inviteCode: z.string().max(32).nullable().default(null),
    }).refine(saysLevel, "pick how you play"),
    run: people.join,
  }),
  capability({ name: "get_me", method: "GET", path: "/v1/me", who: "player", screen: "/me", input: z.object({}), run: people.me }),
  capability({ name: "update_me", method: "POST", path: "/v1/me", who: "player", screen: "/me", refuses: ["not_found"],
    input: z.object({ firstName: firstName.optional(), homeFacilityId: id.optional(), maxTravelMinutes: z.number().int().min(5).max(120).optional() }), run: people.update }),
  capability({ name: "declare_level", method: "POST", path: "/v1/me/level", who: "player", screen: "/me", refuses: ["level_from_matches"],
    input: z.object(level).refine(saysLevel, "pick how you play"), run: people.declareLevel }),
  capability({ name: "invite", method: "POST", path: "/v1/invite", who: "player", screen: "/invite", refuses: ["too_often"], input: z.object({}), run: people.invite }),
  capability({ name: "get_invite", method: "GET", path: "/v1/invite/:code", who: "anyone", screen: "/i", refuses: ["not_found"], input: z.object({ code: z.string().max(32) }), run: people.invitedBy }),
];
