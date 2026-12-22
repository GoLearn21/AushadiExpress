import { z } from "zod";
import { BANDS, YEARS_AWAY, type Band, type YearsAway } from "@rally/domain/rating";
import { capability } from "../capability.js";
import * as people from "../services/people.js";

const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as [K, ...K[]];
/** One word or two, letters only: a first name is not a message. */
export const firstName = z.string().trim().min(1).max(24).regex(/^\p{L}[\p{L}'’\- ]*$/u);

export default [
  capability({
    name: "join", method: "POST", path: "/v1/join", who: "signed_in", screen: "/welcome", refuses: ["adults_only", "already_joined", "not_found"],
    input: z.object({
      marketId: z.string().max(64), homeFacilityId: z.string().max(64), firstName, adult: z.boolean(),
      band: z.enum(keys<Band>(BANDS)).nullable().default(null), declaredLevel: z.number().min(1.5).max(6).nullable().default(null),
      yearsAway: z.enum(keys<YearsAway>(YEARS_AWAY)).default("none"), inviteCode: z.string().max(32).nullable().default(null),
    }).refine((x) => x.band !== null || x.declaredLevel !== null, "pick how you play"),
    run: people.join,
  }),
  capability({ name: "get_me", method: "GET", path: "/v1/me", who: "player", screen: "/me", input: z.object({}), run: people.me }),
];
