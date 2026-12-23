import { z } from "zod";
import { capability } from "../capability.js";
import * as photos from "../services/photos.js";
import * as safety from "../services/safety.js";

const id = z.string().min(1).max(64);
/** Exactly one thing the two of them share. */
const together = { matchId: id.optional(), offerId: id.optional() };
const oneOf = (x: safety.Together) => (x.matchId === undefined) !== (x.offerId === undefined);

export default [
  capability({ name: "block", method: "POST", path: "/v1/people/block", who: "player", screen: "/match", refuses: ["not_found"],
    input: z.object(together).refine(oneOf, "say which match or offer"),
    run: async (ctx, x) => {
      const them = await safety.theOther(ctx, x);
      await safety.block(ctx, them);
      return { stillOn: await safety.stillOn(ctx, them) };
    } }),
  capability({ name: "report", method: "POST", path: "/v1/people/report", who: "player", screen: "/match", refuses: ["not_found", "too_often"],
    input: z.object({ ...together, category: z.enum(["in_danger", "threatened", "harassed", "unsafe_play", "not_who_they_said", "other"]) }).refine(oneOf, "say which match or offer"),
    run: async (ctx, x) => {
      const them = await safety.theOther(ctx, x);
      await safety.reportPlayer(ctx, { otherId: them, category: x.category, matchId: x.matchId ?? null });
      return { ...safety.afterReport(ctx, x.category), stillOn: await safety.stillOn(ctx, them) };
    } }),
  // Raw JPEG or WebP bytes. What they claim to be is not believed.
  capability({ name: "add_photo", method: "POST", path: "/v1/me/photo", who: "player", screen: "/me", refuses: ["bad_photo", "too_long"], input: z.object({ file: z.instanceof(Uint8Array) }), run: photos.addPhoto }),
  capability({ name: "get_photo", method: "GET", path: "/v1/photos/:id", who: "player", screen: "/match", refuses: ["not_found"], input: z.object({ id }), run: photos.photoOf }),
  capability({ name: "export_me", method: "GET", path: "/v1/me/export", who: "player", screen: "/me", input: z.object({}), run: safety.exportData }),
  capability({ name: "delete_me", method: "POST", path: "/v1/me/delete", who: "player", screen: "/me", refuses: ["unavailable"], input: z.object({ sure: z.literal(true) }), run: safety.leave }),
];
