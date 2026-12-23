/** What the match screens are made of. */
import type { Opponent, Ticket } from "@rally/domain/wire";
import { load, type App } from "../../app.js";
import { button, el, link } from "../../ui.js";

export const pathOf = (id: string) => `/v1/matches/${encodeURIComponent(id)}`;
export const line = (cls: string, text: string | null | undefined) => (text ? [el("p", cls, text)] : []);

/** "today, 6 pm" when it stands on its own. */
export const alone = (words: string) => words[0]!.toUpperCase() + words.slice(1);

/** Their photo once it has loaded, their initial until then or if there is none. */
export function face(app: App, { firstName, photo }: Pick<Opponent, "firstName" | "photo">): HTMLElement {
  const f = el("span", "face initial", firstName.slice(0, 1).toUpperCase());
  f.setAttribute("aria-hidden", "true");
  if (photo) void app.api.photo(photo).then((src) => { if (src) { const img = el("img", "face"); img.alt = firstName; img.src = src; f.replaceWith(img); } });
  return f;
}
export const mark = (o: Opponent) => el("span", o.reliable ? "mark earned" : "mark", o.standing);

/** Dates and names on the yellow stub, whatever belongs beside it on the seat. */
export const stub = ({ date }: Ticket, ...seat: Node[]) =>
  [el("div", "stub", el("p", "", date.weekday), el("p", "date", date.day), el("p", "", date.month)), el("div", "seat", ...seat)];

/** A score as the server words it, "6–4, 3–6, they stopped early": the games large, the rest beneath. */
export function games(words: string, cls = "games"): HTMLElement {
  const parts = words.split(", "), sets = parts.filter((p) => /^\d/.test(p)), rest = parts.filter((p) => !/^\d/.test(p)).join(", ");
  return el("div", "", el("p", cls, ...sets.flatMap((s, i) => [...(i ? [" "] : []), el("span", "", s)])), ...line("note", rest && alone(rest)));
}

/** A question with more than two answers. Resolves null if they back out in any way. */
export function choice<T>(title: string, body: (pick: (value: T) => void) => Array<Node | string>, no = "Not now"): Promise<T | null> {
  return new Promise((done) => {
    const d = el("dialog", "sheet"), h = el("h2", "", title); h.id = "choice-title"; h.tabIndex = -1; d.setAttribute("aria-labelledby", h.id);
    let picked: T | null = null;
    d.append(h, ...body((v) => { picked = v; d.close(); }), button(no, () => d.close()));
    d.onclose = () => { d.remove(); done(picked); };
    d.onclick = (e) => { if (e.target === d) d.close(); };
    document.body.append(d); d.showModal(); h.focus();
  });
}
/** Buttons in a row that wraps, for things picked with one tap. */
export const chips = (...b: HTMLButtonElement[]) => el("div", "taps", ...b);
/** Lines to tap, one under another. */
export const rows = (...items: HTMLElement[]) => el("ul", "rows", ...items.map((i) => el("li", "", i)));

/**
 * Keeps a screen true while it is open: again when they come back to the app or to signal, but only
 * drawn if something changed, so nothing moves under someone's thumb. Returns "look again now".
 */
export async function current<T>(app: App, path: string, signal: AbortSignal, paint: (value: T, stale: string | null) => void): Promise<() => Promise<void>> {
  let last = "";
  const look = (always: boolean) => load<T>(app, path, signal, (value, stale) => {
    const now = JSON.stringify([value, stale]);
    if (always || now !== last) { last = now; paint(value, stale); }
  });
  const back = () => { if (!document.hidden && !document.querySelector("dialog[open]")) look(false).catch(() => {}); };
  addEventListener("online", back, { signal }); document.addEventListener("visibilitychange", back, { signal });
  await look(true);
  return () => look(true);
}
/** Old news, and how to get new. */
export const stale = (words: string | null, again: () => unknown) => (words ? [el("div", "stale", el("p", "", words), button("Try again", again, { kind: "plain" }))] : []);

/** The Player's own map app or a page, with nothing but the court's name. */
export function map(court: string, town: string): HTMLAnchorElement {
  const a = link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${court}, ${town}`)}`, court, "map");
  a.target = "_blank"; a.rel = "noopener noreferrer"; a.append(el("span", "unseen", ", open map"));
  return a;
}
