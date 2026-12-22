import "./talk/talk.css";
import tokens from "./tokens.json";
import { startTalk } from "./talk/app.js";
import { demoWorld } from "./talk/demo.js";
import { onDeviceEars } from "./talk/ears.js";
import { deviceVoice } from "./talk/mouth.js";
import { demoTalk } from "./talk/talk.js";
import { paintTheme } from "./theme.js";

paintTheme(tokens);
const met = (() => { try { const was = localStorage.getItem("rally-met"); localStorage.setItem("rally-met", "1"); return was !== null; } catch { return false; } })();
startTalk(document.getElementById("app")!, { ears: onDeviceEars(), mouth: deviceVoice(), talk: demoTalk(demoWorld(), !met), note: "Demo. These players are made up." });
