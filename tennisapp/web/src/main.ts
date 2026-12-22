import "./talk/talk.css";
import tokens from "./tokens.json";
import { startTalk } from "./talk/app.js";
import { demoWorld } from "./talk/demo.js";
import { onDeviceEars } from "./talk/ears.js";
import { deviceVoice } from "./talk/mouth.js";
import { paintTheme } from "./theme.js";

paintTheme(tokens);
startTalk(document.getElementById("app")!, { ears: onDeviceEars(), mouth: deviceVoice(), world: demoWorld(), note: "Demo. These players are made up." });
