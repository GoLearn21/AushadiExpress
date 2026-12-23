/** The Rematch: one tap to ask the same person again, at a time that suits both. */
import type { Ticket, TimesThatWork, When } from "@rally/domain/wire";
import type { App } from "../../app.js";
import { button, el, link } from "../../ui.js";
import { alone, chips, pathOf } from "./parts.js";

/** Null with no signal: there is nothing true to offer. */
export async function againCard(app: App, t: Ticket, signal: AbortSignal): Promise<HTMLElement | null> {
  const them = t.opponent.firstName, card = el("article", "card again");
  const found = await app.api.get<TimesThatWork>(`${pathOf(t.id)}/times`, signal).catch(() => null);
  if (!found) return null;
  const { again, times } = found;
  if (!again) {
    card.append(el("h2", "", `Play ${them} again?`), el("p", "", "I can't find a time that suits you both in the next three weeks. A few more free times could change that."), el("div", "choices", link("/times", "Add more times", "main")));
    return card;
  }
  const ask = async (w: When) => {
    const { matchId } = await app.api.post<{ matchId: string }>(`${pathOf(t.id)}/again`, { startsAt: w.startsAt });
    const h = el("h2", "", `Asked ${them}`); h.tabIndex = -1;
    card.replaceChildren(h, el("p", "when", alone(w.words)), el("p", "where", t.court.name), el("p", "note", "I'll tell you when they answer."), el("div", "choices", link(`/match/${matchId}`, "See it", "quiet")));
    h.focus();
  };
  const others = times.filter((x) => x.startsAt !== again.startsAt), more = chips(...others.map((w) => button(alone(w.words), () => ask(w)))), other = button("Pick another time", () => {
    more.hidden = !more.hidden; other.setAttribute("aria-expanded", String(!more.hidden));
  });
  more.hidden = true; other.setAttribute("aria-expanded", "false");
  card.append(el("h2", "", again.say), el("p", "where", `${alone(again.words)}, ${t.court.name}`), el("div", "choices", button(`Ask ${them}`, () => ask(again), { kind: "main" }), ...(others.length ? [other] : [])), more);
  return card;
}
