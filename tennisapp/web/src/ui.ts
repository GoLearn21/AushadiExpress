/** The parts every screen is made of. Text always goes in as text, never as markup: names are data. */
import { Refused, Unreachable } from "./api.js";
import { el } from "./talk/cards.js";
export { el };

export const link = (href: string, text: string, cls = "") => { const a = el("a", cls, text); a.href = href; return a; };
/** A button that can't be pressed twice while it is working, and says so if it fails. */
export function button(text: string, act: () => unknown, o: { kind?: "main" | "quiet" | "danger" | "plain"; type?: "button" | "submit" } = {}): HTMLButtonElement {
  const b = el("button", o.kind ?? "quiet", text);
  b.type = o.type ?? "button";
  if (o.type !== "submit") b.onclick = () => void busy(b, act);
  return b;
}
export async function busy(b: HTMLButtonElement, act: () => unknown): Promise<void> {
  if (b.getAttribute("aria-disabled") === "true") return;
  // Not `disabled`: that would drop the keyboard's place on the page.
  b.setAttribute("aria-disabled", "true"); b.classList.add("working");
  try { await act(); }
  catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) tell(words(e)); }
  finally { b.removeAttribute("aria-disabled"); b.classList.remove("working"); }
}
export const words = (e: unknown): string => (e instanceof Refused || e instanceof Unreachable || (e instanceof Error && e.constructor === Error) ? e.message : "Something went wrong here. Try again.");

let toast: HTMLElement | null = null, gone = 0;
/** One line at the bottom, read aloud by screen readers. */
export function tell(text: string): void {
  if (!toast) { toast = el("p", "toast"); toast.setAttribute("role", "status"); document.body.append(toast); }
  toast.textContent = ""; clearTimeout(gone);
  requestAnimationFrame(() => { toast!.textContent = text; toast!.classList.add("up"); });
  gone = window.setTimeout(() => { toast!.classList.remove("up"); }, 6000);
}

/** A page with a way back. Focus goes to its heading, so a screen reader starts at the top. */
export function page(root: HTMLElement, o: { title: string; back?: string | null; lead?: string }, ...body: Array<Node | string>): HTMLElement {
  const h1 = el("h1", "", o.title); h1.tabIndex = -1;
  const main = el("main", "page", h1, ...(o.lead ? [el("p", "lead", o.lead)] : []), ...body);
  const back = o.back === null ? null : link(o.back ?? "/", "Back", "back");
  root.className = "paged";
  root.replaceChildren(...(back ? [el("header", "", back)] : []), main);
  h1.focus({ preventScroll: true });
  return main;
}
export const section = (title: string, ...body: Array<Node | string>) => el("section", "part", el("h2", "", title), ...body);
/** Label, control, and an optional hint, tied together. */
export function field(text: string, control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, hint?: string): HTMLElement {
  control.id ||= `f-${text.toLowerCase().replace(/\W+/g, "-")}`;
  const l = el("label", "", text); l.htmlFor = control.id;
  if (!hint) return el("div", "field", l, control);
  const h = el("p", "hint", hint); h.id = `${control.id}-hint`; control.setAttribute("aria-describedby", h.id);
  return el("div", "field", l, h, control);
}
/** One of several, as real radio buttons that look like cards or chips. */
export function choose<T extends string>(legend: string, name: string, options: Array<{ value: T; label: string; more?: string }>, picked: T | null, onPick: (v: T) => void, look: "cards" | "chips" = "cards"): HTMLFieldSetElement {
  return el("fieldset", look, el("legend", "", legend), ...options.map((o) => {
    const i = el("input"); i.type = "radio"; i.name = name; i.value = o.value; i.checked = o.value === picked; i.onchange = () => onPick(o.value);
    return el("label", "", i, el("span", "", o.label, ...(o.more ? [el("small", "", o.more)] : [])));
  }));
}
export function toggle(text: string, on: boolean, change: (on: boolean) => Promise<unknown>, hint?: string): HTMLElement {
  const i = el("input"); i.type = "checkbox"; i.setAttribute("role", "switch"); i.checked = on;
  i.onchange = async () => { const want = i.checked; try { await change(want); } catch (e) { i.checked = !want; tell(words(e)); } };
  return el("label", "switch", el("span", "", text, ...(hint ? [el("small", "", hint)] : [])), i);
}
/** Asks before something that can't be undone. Resolves false if they back out in any way. */
export function ask(o: { title: string; body: Array<Node | string>; yes: string; no?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((done) => {
    const d = el("dialog", "sheet"), h = el("h2", "", o.title); h.id = "ask-title"; d.setAttribute("aria-labelledby", h.id);
    const answer = (y: boolean) => () => d.close(y ? "yes" : "");
    d.append(h, ...o.body, el("div", "choices", button(o.yes, answer(true), { kind: o.danger ? "danger" : "main" }), button(o.no ?? "Not now", answer(false))));
    d.onclose = () => { d.remove(); done(d.returnValue === "yes"); };
    d.onclick = (e) => { if (e.target === d) d.close(""); };
    document.body.append(d); d.showModal();
  });
}
/** Something went wrong on the way in: what, and one way to try again. */
export function trouble(root: HTMLElement, e: unknown, again: () => void): void {
  page(root, { title: e instanceof Refused && e.status === 404 ? "I can't find that" : "That didn't load" }, el("p", "", words(e)), el("div", "choices", button("Try again", again, { kind: "main" })),
    ...(e instanceof Refused && e.reqId ? [el("p", "hint", `If this keeps happening, tell us this number: ${e.reqId}`)] : []));
}
