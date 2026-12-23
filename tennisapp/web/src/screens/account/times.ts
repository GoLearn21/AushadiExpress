/** When someone is free: confirming a week is easier than writing one. Every change is saved, and the answer is an honest count. */
import type { App, Screen } from "../../app.js";
import { button, el, link, section, tell, toggle, words } from "../../ui.js";
import { filled, joined } from "./parts.js";

export type People = { about: number | null; meter: boolean; say: string };
export type TimesView = {
  saved: boolean;
  chips: Array<{ id: string; label: string; hours: string; on: boolean; parts?: Array<{ id: string; label: string; on: boolean }> }>;
  flexible: boolean; also: Array<{ id: string; words: string }>; stale: boolean; people: People;
  oneTime: { say: string; add: string | null } | null;
};

/** How many, in the server's words. The balls stand for fives, and only appear when the number is worth counting. */
export function crowd(p: People): HTMLElement {
  const balls = p.about !== null && p.meter ? [el("span", "balls", ...Array.from({ length: 5 }, (_, i) => el("i", i < p.about! / 5 ? "on" : "")))] : [];
  balls[0]?.setAttribute("aria-hidden", "true");
  return el("div", "crowd", ...balls, el("p", "", p.say));
}

export function timesPicker(app: App, first: TimesView): { box: HTMLElement; save(): Promise<void> } {
  const parts = first.chips.flatMap((c) => c.parts ?? [c]), on = new Set(parts.filter((c) => c.on).map((c) => c.id));
  let flexible = first.flexible, view = first, drop: string[] = [], dirty = false, saving: Promise<void> | null = null;

  const boxes = new Map<string, HTMLInputElement>(), live = el("div", "live"), one = el("div"), also = el("div");
  live.setAttribute("aria-live", "polite");
  const chip = (id: string, label: string, hours: string | null, change: (on: boolean) => void) => {
    const i = el("input"); i.type = "checkbox"; i.onchange = () => { change(i.checked); marks(); void send(); };
    boxes.set(id, i);
    return el("label", "", i, el("span", "", label, ...(hours ? [el("small", "", hours)] : [])));
  };
  const pickOne = (id: string) => (yes: boolean) => { if (yes) on.add(id); else on.delete(id); };
  const group = first.chips.find((c) => c.parts), evenings = group?.parts ?? [];
  const days = el("fieldset", "chips days", el("legend", "unseen", "Which weekday evenings"), ...evenings.map((c) => chip(c.id, c.label, null, pickOne(c.id)))); days.id = "days";
  const open = el("button", "plain", "Pick single evenings"); open.type = "button"; open.setAttribute("aria-controls", "days");
  const unfold = (yes: boolean) => { days.hidden = !yes; open.setAttribute("aria-expanded", String(yes)); };
  open.onclick = () => unfold(days.hidden);
  unfold(evenings.some((c) => c.on) && !evenings.every((c) => c.on));
  const week = el("fieldset", "week", el("legend", "unseen", "Times you can usually play"), ...first.chips.map((c) =>
    chip(c.id, c.label, c.hours, c === group ? (yes) => { for (const e of evenings) pickOne(e.id)(yes); } : pickOne(c.id))));

  /** What is ticked, without redrawing, so the keyboard keeps its place. */
  function marks() {
    for (const [id, i] of boxes) if (id !== group?.id) i.checked = on.has(id);
    const all = group && boxes.get(group.id), n = evenings.filter((c) => on.has(c.id)).length;
    if (all) { all.checked = n === evenings.length; all.indeterminate = n > 0 && n < evenings.length; }
  }
  function answer() {
    const nothing = !on.size && !flexible && !view.also.length;
    live.replaceChildren(nothing ? el("p", "", "Pick at least one time, or I can't find you anyone.") : crowd(view.people));
    const { oneTime } = view, add = oneTime?.add, name = add && parts.find((c) => c.id === add)?.label;
    one.replaceChildren(...(oneTime && !nothing ? [el("article", "card", el("p", "", oneTime.say), ...(add && name ? [button(`Add ${name}`, () => { on.add(add); marks(); return send().then(() => boxes.get(add)?.focus()); })] : []))] : []));
    also.replaceChildren(...(view.also.length ? [section("Times you told me", el("ul", "rows", ...view.also.map((t) => {
      const b = button("Remove", async () => { drop.push(t.id); await send(); boxes.values().next().value?.focus(); }, { kind: "plain" }); b.setAttribute("aria-label", `Remove ${t.words}`);
      return el("li", "", el("div", "", el("span", "", t.words), b));
    })))] : []));
  }
  /** One at a time, and only ever the latest. */
  const save = () => { dirty = true; return saving ??= (async () => {
    try { while (dirty) { dirty = false; const sending = [...drop]; view = await app.api.post<TimesView>("/v1/times", { on: [...on], flexible, drop: sending }); drop = drop.filter((d) => !sending.includes(d)); } answer(); }
    finally { saving = null; }
  })(); };
  const send = () => save().catch((e) => {
    // What they see must be what is saved.
    on.clear(); for (const c of view.chips.flatMap((c) => c.parts ?? [c])) if (c.on) on.add(c.id);
    drop = []; marks(); answer(); tell(words(e));
  });
  marks(); answer();
  return { save, box: el("div", "stack", live, one, week, ...(group ? [open, days] : []), toggle("I'm flexible", flexible, async (yes) => { flexible = yes; try { await save(); } catch (e) { flexible = !yes; throw e; } }, "With a day's notice I can usually make something work."), also) };
}

export const times: Screen = joined((root, { app, go, signal }) => filled<TimesView>(root, { app, signal }, { title: "When you're free", back: "/me" }, "/v1/times", (view) => {
  const picker = timesPicker(app, view), top = el("div");
  if (view.stale) top.append(el("article", "card", el("h2", "", "Still free the same times?"), el("p", "", "It's been a while. One tap keeps your matches coming."), el("div", "choices", button("Yes, still free", async () => {
    await app.api.post("/v1/times/confirm"); await app.me(true);
    top.replaceChildren(); tell("Thanks. I'll keep looking."); root.querySelector("h1")?.focus();
  }, { kind: "main" }))));
  return [top, ...(view.saved ? [] : [el("p", "", "Most people play weekend mornings, so I've picked those. Change anything, then save.")]), picker.box,
    ...(view.saved ? [link("/hold", "See who's around", "quiet")] : [button("Save these times", async () => { await picker.save(); tell("Saved."); go("/hold"); }, { kind: "main" })])];
}));
