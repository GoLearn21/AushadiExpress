/** What was said, as something you can look at and tap. Built with textContent: names are data. */
import type { CardView, Choice } from "@rally/domain/voice/view";

type Tap = (words: string) => void;
/** Photos need the Player's own sign-in, so the page fetches them rather than linking to them. */
export type LoadPhoto = (path: string) => Promise<string | null>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

/** The first button is the filled one. There is never more than one on screen. */
const buttons = (tap: Tap, { choices, filled }: CardView) => choices.length ? [el("div", "choices", ...choices.map(([label, words], i) => {
  const b = el("button", filled && i === 0 ? "main" : "quiet", label);
  b.type = "button";
  b.onclick = () => tap(words);
  return b;
}))] : [];

const line = (cls: string, text: string | undefined) => (text ? [el("p", cls, text)] : []);

function face(name: string, path: string | null, load: LoadPhoto | undefined): Node[] {
  if (!path || !load) return [];
  const img = el("img", "face"); img.alt = name; img.width = img.height = 48;
  img.hidden = true;
  void load(path).then((src) => { if (src) { img.src = src; img.hidden = false; } }).catch(() => {});
  return [img];
}

export function render(c: CardView, tap: Tap, load?: LoadPhoto): HTMLElement {
  // A match both people said yes to: the thing worth keeping, so it looks like a ticket.
  if (c.kind === "ticket" && c.when) return el("article", "card ticket",
    el("div", "stub", el("p", "", c.when.weekday), el("p", "date", c.when.day), el("p", "", c.when.month)),
    el("div", "seat", ...line("level", c.over), el("h2", "", c.title), el("p", "when", c.when.clock), ...line("where", c.where), ...line("note", c.note), ...buttons(tap, c)));

  const bar = c.bar && el("div", "bar", el("i"));
  if (bar) (bar.firstChild as HTMLElement).style.width = `${c.bar!.counted ? (c.bar!.kept / c.bar!.counted) * 100 : 0}%`;
  return el("article", "card", ...line("level", c.over),
    c.person ? el("div", "who", ...face(c.title, c.person.photo, load), el("h2", "", c.title), el("span", c.person.earned ? "mark earned" : "mark", c.person.standing)) : el("h2", "", c.title),
    ...line("level", c.person?.level), ...line("when", c.when?.text ?? c.line), ...line("where", c.where), ...line("score", c.score), ...(bar ? [bar] : []), ...line("note", c.note), ...buttons(tap, c));
}
export const chip = ([label, words]: Choice, tap: Tap) => { const b = el("button", "", label); b.type = "button"; b.onclick = () => tap(words); return b; };

/** Made once, so what someone has typed survives the next thing they say. */
export function inviteCard(link: () => Promise<string>): HTMLElement {
  const box = el("textarea"); box.id = "invite"; box.rows = 3; box.setAttribute("aria-label", "Your message");
  box.value = `I'm using Rally to find tennis matches nearby. Want to play this week? ${location.origin}`;
  void link().then((url) => { box.value = box.value.replace(location.origin, url); }).catch(() => {});
  const go = el("button", "main", "share" in navigator ? "Send it" : "Copy message"); go.type = "button";
  go.onclick = async () => {
    try {
      if ("share" in navigator) return void await navigator.share({ text: box.value });
      await (navigator as Navigator).clipboard.writeText(box.value); go.textContent = "Copied";
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) { box.select(); go.textContent = "Selected, now copy"; } }
  };
  return el("article", "card", el("h2", "", "Invite a friend"), box, el("p", "note", "You send it, to whoever you choose."), el("div", "choices", go));
}
