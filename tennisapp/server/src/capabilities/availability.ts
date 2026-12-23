import { z } from "zod";
import { capability } from "../capability.js";
import * as availability from "../services/availability.js";

export default [
  capability({ name: "get_times", method: "GET", path: "/v1/times", who: "player", screen: "/times", input: z.object({}), run: availability.times }),
  capability({ name: "set_times", method: "POST", path: "/v1/times", who: "player", screen: "/times",
    input: z.object({ on: z.array(z.enum(availability.CHIP_IDS)).max(9), flexible: z.boolean(), drop: z.array(z.string().max(32)).max(50).default([]) }), run: availability.setTimes }),
  capability({ name: "confirm_times", method: "POST", path: "/v1/times/confirm", who: "player", screen: "/times", refuses: ["not_yet"], input: z.object({}), run: availability.confirmTimes }),
];
