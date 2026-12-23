/** Every Match, with whatever is waiting on this Player first. */
import type { MatchList, Ticket } from "@rally/domain/wire";
import type { Screen } from "../../app.js";
import { keep } from "../../cache.js";
import { el, link, page, section } from "../../ui.js";
import { waiting } from "../account/parts.js";
import { alone, current, line, pathOf, rows, stale, stub } from "./parts.js";
import { queue } from "./queue.js";
import type { OfferAnswer } from "./offer.js";

const to = (t: Ticket) => (t.actions.includes("report_score") ? `/match/${t.id}/score` : `/match/${t.id}`);
/** A small ticket: still a ticket, so what is coming up can be told apart from what has been. */
function small(t: Ticket): HTMLElement {
  const a = el("a", "card ticket small", ...stub(t, el("h3", "", t.headline), el("p", "when", alone(t.when.words)), el("p", "where", t.court.name), ...line("note", t.note)));
  a.href = to(t);
  return a;
}
function row(t: Ticket): HTMLElement {
  const a = el("a", "", el("span", "", t.headline, el("small", "", [alone(t.when.words), t.court.name].join(" · "))));
  a.href = to(t);
  return a;
}
const some = <T>(all: T[], title: string, draw: (all: T[]) => Node[]) => (all.length ? [section(title, ...draw(all))] : []);

export const list: Screen = async (root, { app, signal }) => {
  const body = el("div", "stack", waiting()), offered = el("div", "queue");
  page(root, { title: "Matches" }, queue(app, signal), offered, body);
  const again = await current<MatchList>(app, "/v1/matches", signal, (m, old) => {
    // So each of these can be opened at a court with no signal.
    if (!old) for (const t of Object.values(m).flat()) keep(pathOf(t.id), t);
    const all = [
      ...some(m.waitingOnMe, "Waiting for you", (x) => x.map(small)), ...some(m.upcoming, "Coming up", (x) => x.map(small)),
      ...some(m.awaitingScore, "Scores", (x) => [rows(...x.map(row))]), ...some(m.waitingOnThem, "Waiting for them", (x) => [rows(...x.map(row))]), ...some(m.recent, "Before", (x) => [rows(...x.map(row))]),
    ];
    body.replaceChildren(...stale(old, () => again()), ...(all.length ? all : [
      el("div", "empty", el("p", "big", "No matches yet"), el("p", "", "Tell me when you can play and I'll find someone near you, at your level.")), link("/", "Talk to Rally", "main wide")]));
  });
  void app.api.get<OfferAnswer>("/v1/offer", signal).then(({ offer: o }) => {
    if (o) { const a = el("a", "", el("span", "", o.again ? `Still interested in ${o.person.firstName}?` : `${o.person.firstName} could play`, el("small", "", `${alone(o.when.words)} · ${o.court.name}`))); a.href = "/offer"; offered.append(rows(a)); }
  }).catch(() => {});
};
