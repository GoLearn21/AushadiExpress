/** What every Operator screen stands on: which Market, how long things take, and the frame around it. */
import type { App, Screen } from "../../app.js";
import { Refused } from "../../api.js";
import { button, el, field, link, page } from "../../ui.js";
import { feedback } from "../feedback.js";
import { remembered } from "../account/parts.js";
import { rows } from "../matches/parts.js";

type At = Parameters<Screen>[1];
export type Who = { id: string; firstName: string };
export type Desk = {
  get<T>(path: string): Promise<T>;
  /** Does something as the Operator. The time since they opened this, or last did something here, goes with it. */
  does<T>(path: string, body?: object): Promise<T>;
};

/** Which Market, for someone who runs more than one. */
export const chosen = remembered<{ id: string }>("market");
const about = (path: string, marketId: string | undefined) => `/v1/operator/${path}${marketId ? `${path.includes("?") ? "&" : "?"}marketId=${encodeURIComponent(marketId)}` : ""}`;

/** For whoever runs a Market. Anyone else is told what they'd be told about any address that doesn't exist. */
export const operators = (show: (root: HTMLElement, at: At, desk: Desk) => ReturnType<Screen>): Screen => async (root, at) => {
  const { app: { api }, signal } = at, { id: marketId } = chosen.get() ?? {};
  let opened = new Date().toISOString();
  const desk: Desk = {
    // Never kept on the phone: these are other people's troubles.
    get: async <T>(path: string) => { const value = await api.get<T>(about(path, marketId), signal); signal.throwIfAborted(); return value; },
    async does<T>(path: string, body: object = {}) {
      const answer = await api.post<T>(`/v1/operator/${path}`, { ...body, openedAt: opened, ...(marketId && { marketId }) });
      opened = new Date().toISOString();
      return answer;
    },
  };
  try { return await show(root, at, desk); }
  catch (e) {
    if (!(e instanceof Refused && e.code === "not_operator")) throw e;
    // They may have run the one they last looked at, and not any more.
    if (marketId) { chosen.set(null); return operators(show)(root, at); }
    document.title = "Rally";
    page(root, { title: "There's nothing here" }, link("/", "Talk to Rally", "main"));
  }
};

const PLACES = [["/operator", "Today"], ["/operator/force", "Make a match"], ["/operator/numbers", "Numbers"], ["/operator/settings", "Settings"]] as const;
/** `beside` is the list this came from: its own column where there is room, and out of the way on a phone while something is `open`. */
export function frame(root: HTMLElement, app: App, o: { title: string; lead?: string; back?: { href: string; text: string }; beside?: HTMLElement; open?: boolean }, ...body: Array<Node | string>): void {
  const h1 = el("h1", "", o.title), here = el("div", "here", h1, ...(o.lead ? [el("p", "lead", o.lead)] : []), ...body), off = el("div");
  h1.tabIndex = -1;
  const nav = el("nav", "places", ...PLACES.map(([href, text]) => {
    const a = link(href, text), at = location.pathname;
    if (href === "/operator" ? !PLACES.some(([p]) => p !== href && at.startsWith(p)) : at.startsWith(href)) a.setAttribute("aria-current", at === href ? "page" : "true");
    return a;
  }));
  nav.setAttribute("aria-label", "Running this area");
  root.className = "paged console";
  root.replaceChildren(el("header", "", link(o.back?.href ?? "/", o.back?.text ?? "Rally", "back"), nav),
    el("main", ["page", o.beside && "split", o.open && "open"].filter(Boolean).join(" "), here, ...(o.beside ? [o.beside] : [])), off);
  h1.focus({ preventScroll: true });
  // An Operator who doesn't play has nobody to send it as.
  void app.me().then((me) => { if (me && me !== "new") off.replaceWith(el("footer", "", feedback(app, "/operator"))); }).catch(() => {});
}

export type Found = Who & { band: string; home: string; paused: boolean };
/** Finding someone by the start of their first name. */
export function finder(desk: Desk, label: string, item: (p: Found) => HTMLElement): HTMLElement {
  const box = el("input"), list = el("div"), said = el("p", "hint");
  box.type = "search"; box.autocomplete = "off"; box.maxLength = 24; said.setAttribute("role", "status");
  let wait = 0, asked = 0;
  const look = async () => {
    const mine = ++asked, name = box.value.trim();
    if (!name) { list.replaceChildren(); said.textContent = ""; return; }
    const { people } = await desk.get<{ people: Found[] }>(`players?name=${encodeURIComponent(name)}`);
    if (mine !== asked) return;
    list.replaceChildren(...(people.length ? [rows(...people.map(item))] : []));
    said.textContent = people.length ? `${people.length} found` : `Nobody here starts with "${name}".`;
  };
  box.oninput = () => { clearTimeout(wait); wait = window.setTimeout(() => void look().catch(() => { said.textContent = "I couldn't look that up. Try again."; }), 200); };
  return el("div", "stack finder", field(label, box, "The start of it is enough."), said, list);
}
export const foundRow = (p: Found) => el("span", "", p.firstName, el("small", "", [p.band, p.home, p.paused && "Paused"].filter(Boolean).join(", ")));

/** Their phone and email, only when asked for: every look is on record. */
export function contact(desk: Desk, who: Who): HTMLElement {
  const box = el("div", "contact"), show = button(`Show ${who.firstName}'s number`, async () => {
    const { phone, email } = await desk.does<{ phone: string | null; email: string | null }>(`player/${encodeURIComponent(who.id)}/contact`);
    const ways = [...(phone ? [link(`tel:${phone}`, `Call ${phone}`, "quiet"), link(`sms:${phone}`, "Send a text", "quiet")] : []), ...(email ? [link(`mailto:${email}`, email, "quiet")] : [])];
    box.replaceChildren(el("p", "", el("strong", "", who.firstName)), ...(ways.length ? ways : [el("p", "hint", "They haven't left a phone or an email.")]));
    ways[0]?.focus();
  });
  box.append(show);
  return box;
}
