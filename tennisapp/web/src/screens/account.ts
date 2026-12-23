/** Joining, and everything about yourself. */
import type { Route } from "../app.js";
import { help, invite } from "./account/help.js";
import { hold } from "./account/hold.js";
import { privacyPolicy, terms } from "./account/legal.js";
import { changeLevel } from "./account/level.js";
import { details, me } from "./account/me.js";
import { messages } from "./account/messages.js";
import { notifications } from "./account/notifications.js";
import { privacy } from "./account/privacy.js";
import { times } from "./account/times.js";
import { welcomeRoutes } from "./account/welcome.js";

export const accountRoutes: Route[] = [
  ...welcomeRoutes,
  { path: "/times", title: "When you're free", show: times },
  { path: "/hold", title: "Looking for your match", show: hold },
  { path: "/me", title: "You", show: me },
  { path: "/me/details", title: "About you", show: details },
  { path: "/me/level", title: "How you play", show: changeLevel },
  { path: "/me/notifications", title: "How I reach you", show: notifications },
  { path: "/me/privacy", title: "Privacy and your data", show: privacy },
  { path: "/messages", title: "Messages", show: messages },
  { path: "/invite", title: "Invite a friend", show: invite },
  { path: "/help", title: "Help", show: help },
  { path: "/privacy", title: "Privacy policy", show: privacyPolicy },
  { path: "/terms", title: "Terms", show: terms },
];
