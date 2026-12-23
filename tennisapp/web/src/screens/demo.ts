import type { Screen } from "../app.js";
import { startTalk } from "../talk/app.js";
import { demoWorld } from "../talk/demo.js";
import { onDeviceEars } from "../talk/ears.js";
import { deviceVoice } from "../talk/mouth.js";
import { demoTalk } from "../talk/talk.js";

/** Made-up people, everything in this browser, nothing sent anywhere. */
export const demo: Screen = (root) => startTalk(root, { ears: onDeviceEars(), mouth: deviceVoice(), talk: demoTalk(demoWorld(), true), note: "Demo. These players are made up." });
