/** Everything Rally can do. A capability that isn't in this list doesn't exist. */
import type { Capability } from "../capability.js";
import availability from "./availability.js";
import clock from "./clock.js";
import matches from "./matches.js";
import messages from "./messages.js";
import offers from "./offers.js";
import ops from "./ops.js";
import people from "./people.js";
import safety from "./safety.js";
import scores from "./scores.js";
import talk from "./talk.js";

export const capabilities: Capability[] = [people, availability, offers, matches, scores, talk, messages, safety, ops, clock].flat();
