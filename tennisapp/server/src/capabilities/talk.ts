import { z } from "zod";
import { capability } from "../capability.js";
import { listen } from "../services/listen.js";
import * as talk from "../services/talk.js";

export default [
  capability({ name: "open_talk", method: "POST", path: "/v1/talk/open", who: "player", screen: "/", input: z.object({}), run: talk.open }),
  capability({ name: "take_turn", method: "POST", path: "/v1/talk/turn", who: "player", screen: "/", refuses: ["stale_turn", "too_often"],
    input: z.object({ turn: z.number().int().min(0), heard: z.string().trim().min(1).max(300), typed: z.boolean().default(false) }), run: talk.take }),
  // Waits on another company's server, so it holds no transaction. Saying it twice only writes it down twice.
  capability({ name: "listen", method: "POST", path: "/v1/talk/listen", who: "player", screen: "/", changes: false, refuses: ["no_consent", "too_long", "unavailable"],
    input: z.object({ file: z.instanceof(Uint8Array), type: z.literal("audio/wav") }), run: listen }),
];
