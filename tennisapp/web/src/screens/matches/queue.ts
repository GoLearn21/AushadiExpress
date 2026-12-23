/** Scores that haven't reached Rally yet, where they can be seen and put right. */
import type { App } from "../../app.js";
import type { Unsent } from "../../outbox.js";
import { button, el, link } from "../../ui.js";
import { games, line } from "./parts.js";

/** What is happening to it, honestly. */
export const state = (app: App, e: Unsent) =>
  e.refused ? { title: `Your score against ${e.name} didn't go through`, say: e.refused.say }
  : app.outbox.sending() ? { title: "Sending your score", say: `Against ${e.name}. It's saved on this phone.` }
  : e.late ? { title: "Couldn't send this score", say: `Against ${e.name}. It's still saved on this phone, and I'll keep trying.` }
  : e.reqId ? { title: "Waiting to send", say: `Against ${e.name}. Something went wrong on our side. I'll keep trying.` }
  : { title: "Waiting for signal", say: `Against ${e.name}. It's saved on this phone and goes when you're back online.` };
export const requestNo = (e: Unsent) => line("hint", (e.late || e.refused) && e.reqId ? `If this keeps happening, tell us this number: ${e.reqId}` : null);

/** Everything still waiting, kept up to date. Takes no room when there is nothing. */
export function queue(app: App, signal: AbortSignal): HTMLElement {
  const box = el("div", "queue"); box.setAttribute("role", "status");
  const paint = async () => {
    const all = await app.outbox.list();
    if (signal.aborted) return;
    const had = box.contains(document.activeElement);
    box.replaceChildren(...all.map((e) => {
      const { title, say } = state(app, e);
      return el("article", "card", el("h2", "", title), games(e.words, "when"), el("p", "note", say), ...requestNo(e),
        el("div", "choices", e.refused ? link(`/match/${e.matchId}/score`, "Put it right", "main") : button("Try again", () => app.outbox.flush(), { kind: "main" })));
    }));
    if (had) (box.querySelector<HTMLElement>("button, a") ?? document.querySelector<HTMLElement>("h1"))?.focus();
  };
  app.outbox.watch(() => void paint(), signal); void paint();
  return box;
}
