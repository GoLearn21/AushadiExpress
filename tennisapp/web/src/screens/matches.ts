/** Matches, from being asked to the agreed score. */
import type { Route } from "../app.js";
import { joined } from "./account/parts.js";
import { list } from "./matches/list.js";
import { offer } from "./matches/offer.js";
import { report } from "./matches/report.js";
import { score } from "./matches/score.js";
import { ticket } from "./matches/ticket.js";

export const matchRoutes: Route[] = [
  { path: "/matches", title: "Matches", show: joined(list) },
  { path: "/offer", title: "Someone to play", show: joined(offer) },
  { path: "/match/:id", title: "Your match", show: joined(ticket) },
  { path: "/match/:id/score", title: "Score", show: joined(score) },
  { path: "/match/:id/report", title: "Something's wrong", show: joined(report) },
];
