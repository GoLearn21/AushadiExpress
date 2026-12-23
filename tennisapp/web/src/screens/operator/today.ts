/** What is waiting, most urgent first, and settling it one after another. */
import type { Item, Queue, QueueId } from "../../../../server/src/services/ops.js";
import type { Moment, PlayerPage } from "../../../../server/src/services/ops/people.js";
import { Refused } from "../../api.js";
import type { App } from "../../app.js";
import { ask, button, choose, el, link, section, tell } from "../../ui.js";
import { atRest, form, tick, waiting } from "../account/parts.js";
import { rows } from "../matches/parts.js";
import { contact, finder, foundRow, frame, operators, type Desk, type Who } from "./desk.js";

type Today = { market: { id: string; name: string }; queues: Queue[] };
/** One line of the list. The Offers are one line together, because they are dealt with together. */
type Entry = { queue: Queue; item: Item; href: string };

const SHOWN = 5;
/** Nothing the Operator can press settles these, so they are never the next thing to do. */
const ONLY_TO_KNOW: QueueId[] = ["jobs", "messages"];
const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const hrefOf = (q: QueueId, i: Item) => (q === "disputes" || q === "no_shows" ? `/operator/match/${encodeURIComponent(i.matchId!)}` : q === "reports" ? `/operator/report/${encodeURIComponent(i.id)}`
  : `/operator?item=${q === "offers" ? q : `${q}:${encodeURIComponent(i.id)}`}`);
function entriesOf({ queues }: Today): Entry[] {
  const all = queues.flatMap((queue) => (queue.id === "offers" ? queue.items.slice(0, 1).map((i) => ({ ...i, title: `${s(queue.count, "Offer")} to look at`, note: i.title + (queue.count > 1 ? `, and ${queue.count - 1} more` : "") })) : queue.items)
    .map((item) => ({ queue, item, href: hrefOf(queue.id, item) })));
  return [...all.filter((e) => e.item.urgent), ...all.filter((e) => !e.item.urgent)];
}
const toDo = (all: Entry[]) => all.filter((e) => !ONLY_TO_KNOW.includes(e.queue.id));

/** What was here a moment ago, so moving to the next one doesn't blink. Never outlives the page, and never crosses a sign-in. */
let before: { who: string | null; market: string | undefined; is: Today } | null = null;

export const today = operators(async (root, { app, params, query, signal, go }, desk) => {
  const path = location.pathname + location.search, open = params.id !== undefined || query.has("item");
  const who = app.session.who(), was = before?.who === who ? before.is : null;
  if (!was) frame(root, app, { title: open ? "One moment" : "Today" }, waiting());
  let is = was ?? (await desk.get<Today>("today"));
  const beside = el("aside");
  const paint = () => { before = { who, market: is.market.id, is }; beside.replaceChildren(...list(app, desk, is, path)); };
  paint();
  const all = entriesOf(is), here = all.filter((e) => e.href === path);

  /** Says what happened, then on to whatever comes after this. */
  const done = async (say: string) => {
    tell(say);
    is = await desk.get<Today>("today"); before = { who, market: is.market.id, is };
    const now = toDo(entriesOf(is)), left = (e: Entry) => now.some((x) => x.href === e.href);
    go((all.slice(all.findIndex((e) => e.href === path)).find(left) ?? now[0])?.href ?? "/operator", { replace: true });
  };
  /** Someone else, or time, may have settled it first. */
  const act = async (path: string, body: object, say: string | ((answer: never) => string)) => {
    let answer: unknown;
    try { answer = await desk.does(path, body); }
    catch (e) { if (e instanceof Refused && e.code === "already_done") return done(e.message); throw e; }
    await done(typeof say === "string" ? say : say(answer as never));
  };

  const back = { href: "/operator", text: "Today" };
  if (!open) front(); else if (here.length) detail(); else if (was) await look(); else settled();
  // From memory first, then as it is now.
  if (was && !signal.aborted && here.length + Number(!open)) await look();

  async function look() {
    const old = JSON.stringify(is);
    is = await desk.get<Today>("today");
    if (signal.aborted || JSON.stringify(is) === old) { if (open && !here.length) settled(); return; }
    const now = entriesOf(is).filter((e) => e.href === path);
    const held = document.activeElement instanceof HTMLAnchorElement && beside.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
    paint();
    if (held) [...beside.querySelectorAll("a")].find((a) => a.getAttribute("href") === held)?.focus();
    // What they are reading only changes if it is no longer there to be done.
    if (!open) front(); else if (now.length && !here.length) { here.push(...now); detail(); } else if (!now.length) settled();
  }

  function front() {
    const waitingFor = toDo(entriesOf(is)), n = is.queues.reduce((sum, q) => sum + q.count, 0) + is.queues.flatMap((q) => q.items).filter((i) => i.id === "clock").length * 0;
    if (!n) frame(root, app, { title: "All clear", lead: `Nothing is waiting for you in ${is.market.name}.`, beside }, atRest());
    else frame(root, app, { title: "Today", lead: `${s(n, "thing")} waiting in ${is.market.name}.`, beside }, ...(waitingFor[0] ? [link(waitingFor[0].href, "Start with the first", "main wide")] : []));
  }
  function settled() { frame(root, app, { title: "Nothing left to do here", lead: "It's settled, or it sorted itself out.", back, beside, open: true }, link("/operator", "Back to today", "main wide")); }
  function detail() {
    const [{ queue, item }] = here as [Entry, ...Entry[]], x: Doing = { app, desk, act, done, go };
    const title = queue.id === "offers" ? "Offers to release" : item.title;
    frame(root, app, { title, back, beside, open: true }, ...(queue.id === "offers" ? offers(x, queue) : here.flatMap((e, i) => [...(i ? [el("h2", "", e.item.title)] : []), facts(e.item), ...DRAW[e.queue.id as Exclude<QueueId, "offers">](x, e.item, e.queue)])));
  }
});

function list(app: App, desk: Desk, is: Today, path: string): Node[] {
  const row = ({ item, href }: Entry) => {
    const a = link(href, "", item.urgent ? "urgent" : ""); a.append(el("span", "", item.title, el("small", "", item.note), ...(item.due ? [el("small", "due", item.due)] : [])));
    if (href === path) a.setAttribute("aria-current", "page");
    return a;
  };
  const group = (title: string, count: number, all: Entry[]) => {
    const at = all.findIndex((e) => e.href === path), box = el("div"), draw = (n: number) => box.replaceChildren(rows(...all.slice(0, n).map(row)));
    const more = button(`Show all ${all.length}`, () => { draw(all.length); more.remove(); box.querySelectorAll("a")[SHOWN]?.focus(); }, { kind: "plain" });
    const many = all.length > SHOWN && at < SHOWN;
    draw(many ? SHOWN : all.length);
    const h = el("h2", "", title, " ", el("span", "count", String(count)));
    return el("section", "part", h, box, ...(many ? [more] : []), ...(count > all.length && all[0]!.queue.id !== "offers" ? [el("p", "hint", `The first ${all.length} of ${count}.`)] : []));
  };
  const all = entriesOf(is), urgent = all.filter((e) => e.item.urgent);
  const pass = button("Look for matches now", async () => tell(await runPass(desk)));
  return [
    ...(urgent.length ? [group("Right now", urgent.length, urgent)] : []),
    ...is.queues.map((q) => [q, all.filter((e) => e.queue === q && !e.item.urgent)] as const).filter(([, e]) => e.length).map(([q, e]) => group(q.title, q.id === "offers" ? q.count : q.count - q.items.filter((i) => i.urgent).length, e)),
    section("Find a Player", finder(desk, "First name", (p) => { const a = link(`/operator/player/${encodeURIComponent(p.id)}`, ""); a.append(foundRow(p)); return a; })),
    section("Matching", el("p", "hint", "Rally looks every day by itself. This looks now."), pass),
  ];
}

type Pass = { phase: "running" | "done" | "failed"; players: number; offers: number };
async function runPass(desk: Desk): Promise<string> {
  const { passId } = await desk.does<{ passId: string }>("pass"), p = await desk.get<Pass>(`pass/${passId}`);
  return p.phase === "failed" ? "That didn't work, and nothing changed. It's in the log." : `Looked for ${s(p.players, "Player")} and made ${s(p.offers, "Offer")}.`;
}

// Each kind of thing, and what can be done about it ------------------------------------------------
type Doing = { app: App; desk: Desk; go(path: string): void; done(say: string): Promise<void>; act(path: string, body: object, say: string | ((answer: never) => string)): Promise<void> };
const facts = (i: Item) => el("div", "facts", el("p", "lead", i.note), ...(i.due ? [el("p", "due", i.due)] : []));
const card = (title: string, ...body: Node[]) => el("article", "card", el("h3", "", title), ...body);
const choices = (...b: Node[]) => el("div", "choices", ...b);
const pageOf = (p: Who) => link(`/operator/player/${encodeURIComponent(p.id)}`, `${p.firstName}'s page`, "aside");
const talk = ({ desk }: Doing, people: Who[], title = "Talk to them") => section(title, el("div", "acts", ...people.map((p) => contact(desk, p))), el("div", "small", ...people.map(pageOf)));
const there = (n: number) => (n ? ` ${s(n, "match")}${n === 1 ? "" : ""}`.replace(/matchs$/, "matches") + ` still to be played there. Check ${n === 1 ? "it still works" : "they still work"}.` : "");
export const matchesThere = ({ matchesThere: n }: { matchesThere: number }) => `Done.${there(n)}`;

/** Two ways it could go, next to each other and equally easy. */
const either = (...ways: HTMLElement[]) => el("div", "either", ...ways);

const rescue = (x: Doing, { people: [p] }: Item) => [
  card("Find them someone", choices(link(`/operator/force?for=${encodeURIComponent(p!.id)}`, `Make a match for ${p!.firstName}`, "main"), button("Look for matches now", async () => x.done(await runPass(x.desk))))), talk(x, [p!])];

const DRAW: Record<Exclude<QueueId, "offers">, (x: Doing, i: Item, q: Queue) => Node[]> = {
  disputes(x, i, q) {
    const rule = (score: object | null, title: string, body: string, yes: string, say: string) => async () => {
      if (await ask({ title, body: [el("p", "", body)], yes, no: "Go back" })) await x.act(`disputes/${encodeURIComponent(i.id)}/rule`, { score }, say);
    };
    return [el("p", "", q.next),
      either(...i.versions!.map((v) => el("article", "card", el("p", "level", `${v.by.firstName} says`), el("h2", "", v.words),
        choices(button(`Use ${v.by.firstName}'s`, rule(v.score, `Count it as "${v.words}"?`, "Their levels move by it, and it can't be changed afterward. What each of them sent is kept.", "Count it", `Counted: ${v.words}.`), { kind: "main" }))))),
      button("Nobody can know", rule(null, "Count it for nobody?", "It stays a played match, and nobody's level moves. It can't be changed afterward.", "Count it for nobody", "Settled. It counts for nobody.")),
      talk(x, i.people)];
  },
  no_shows(x, i) {
    const [accused, reporter] = i.people as [Who, Who], did = el("div", "", waiting());
    const rule = (counts: boolean, title: string, body: string, say: string) => async () => {
      if (await ask({ title, body: [el("p", "", body)], yes: counts ? "Count it" : "Don't count it", no: "Go back" })) await x.act(`no-shows/${encodeURIComponent(i.matchId!)}/rule`, { playerId: accused.id, counts }, say);
    };
    void evidence(x.desk, i.matchId!, [accused, reporter]).then((rows) => did.replaceChildren(rows)).catch(() => did.replaceChildren(el("p", "hint", "I couldn't load this. Their pages have it too.")));
    return [either(
      el("article", "card", el("h2", "", `${accused.firstName} didn't come`), el("p", "note", "It counts as a missed match."), choices(button("Count it", rule(true, `Count it against ${accused.firstName}?`, "It goes on their record as a match they missed. Two in a year pauses them.", `Counted. ${accused.firstName} missed that one.`), { kind: "main" }))),
      el("article", "card", el("h2", "", "Can't be sure"), el("p", "note", "It counts against nobody."), choices(button("Don't count it", rule(false, "Count it against nobody?", `${accused.firstName}'s record stays as it is.`, "Settled. It counts against nobody."), { kind: "main" })))),
    section("What each of them did", did), talk(x, i.people)];
  },
  reports(x, i) {
    const accused = i.people[1]!, name = accused.firstName;
    const WAYS = {
      no_action: ["Nothing needed", `${name} hears nothing about it.`], warned: ["I warned them", `This only writes it down. Rally doesn't tell ${name}, so talk to them first.`],
      paused: ["Pause them", `${name} isn't matched until you un-pause them. Rally tells them that much, and never why.`],
      removed: ["Remove them", `${name} is out for good and can't come back with this sign-in. Their matches still to come are called off, and nobody is told why.`],
    } as const;
    let way: keyof typeof WAYS | null = null;
    return [talk(x, i.people), card("What did you do?", form("Close the report", async () => {
      if (!way) throw new Error("Pick what you did first.");
      const [label, means] = WAYS[way], removed = way === "removed";
      if (await ask({ title: removed ? `Remove ${name} for good?` : "Close this report?", body: [el("p", "", removed ? means : `${label}. ${means}`)], yes: removed ? "Remove them" : "Close it", no: "Go back", danger: removed })) await x.act(`reports/${encodeURIComponent(i.id)}/close`, { outcome: way }, `Closed. ${{ no_action: "Nothing needed", warned: `You warned ${name}`, paused: `${name} is paused`, removed: `${name} is out` }[way]}.`);
    }, choose(`About ${name}`, "way", Object.entries(WAYS).map(([value, [label]]) => ({ value: value as keyof typeof WAYS, label })), null, (v) => { way = v; }, "chips"))),
    ...(i.matchId ? [el("p", "hint", "They met through a match. Each of their pages shows it.")] : [])];
  },
  paused: (x, i) => [talk(x, i.people, "Call them first"), card("Had the talk?", el("p", "", `${i.title} is told they're back, and Rally starts looking for them again.`),
    choices(button(`Un-pause ${i.title}`, () => x.act(`player/${encodeURIComponent(i.id)}/pause`, { paused: false }, `${i.title} is back, and has been told.`), { kind: "main" })))],
  first_offers: rescue,
  no_offer: rescue,
  courts: (x, i) => [card("Is it true?", choices(button("Yes, use it", () => x.act(`corrections/${encodeURIComponent(i.id)}`, { use: true }, matchesThere), { kind: "main" }), button("No, leave it", () => x.act(`corrections/${encodeURIComponent(i.id)}`, { use: false }, "Left as it was."))))],
  feedback: (x, i, q) => [card(q.next, choices(button("Mark it handled", () => x.act(`feedback/${encodeURIComponent(i.id)}/handled`, {}, "Handled."), { kind: "main" }))), talk(x, i.people, "See what they saw")],
  jobs: (_, i, q) => [el("p", "", i.id === "clock" ? "Offers, reminders and deadlines all wait for it. Follow the runbook for a stopped clock." : q.next)],
  messages: (x, i, q) => [el("p", "", q.next), ...(i.people.length ? [talk(x, i.people)] : [])],
};

function offers(x: Doing, q: Queue): Node[] {
  const picked = new Set(q.items.map((i) => i.id));
  const name = () => `Release ${s(picked.size, "Offer")}`;
  const send = button(name(), async () => {
    if (!picked.size) throw new Error("Tick at least one first.");
    if (!(await ask({ title: `${name()}?`, body: [el("p", "", "Each one goes to the person named first, right away.")], yes: "Release", no: "Go back" }))) return;
    const { released } = await x.desk.does<{ released: string[] }>("offers/release", { ids: [...picked] }), lost = picked.size - released.length;
    await x.done(`Released ${s(released.length, "Offer")}.${lost ? ` ${lost} couldn't happen any more, so I'm looking again for them.` : ""}`);
  }, { kind: "main" });
  const line = (i: Item) => {
    const { box, row } = tick("", true), text = el("span", "", i.title, el("small", "", i.note), ...(i.due ? [el("small", "due", i.due)] : []));
    row.lastChild!.replaceWith(text);
    box.onchange = () => { if (box.checked) picked.add(i.id); else picked.delete(i.id); send.textContent = name(); };
    const no = button("Reject", async () => {
      if (await ask({ title: `Reject ${i.title}?`, body: [el("p", "", `${i.people[0]!.firstName} never sees it, and I look for someone else for them.`)], yes: "Reject it", no: "Go back" })) await x.act("offers/reject", { id: i.id }, `Rejected. I'm looking again for ${i.people[0]!.firstName}.`);
    }, { kind: "plain" });
    no.setAttribute("aria-label", `Reject ${i.title}`);
    return el("li", "", row, no);
  };
  send.classList.add("wide");
  return [el("p", "lead", "Untick any you want to leave for now."), el("ul", "ticks offers", ...q.items.map(line)), ...(q.count > q.items.length ? [el("p", "hint", `The first ${q.items.length} of ${q.count}.`)] : []), send];
}

/** What both of them did about this match, in order. */
async function evidence(desk: Desk, matchId: string, people: Who[]): Promise<HTMLElement> {
  const theirs = await Promise.all(people.map(async (p) => (await desk.get<PlayerPage>(`player/${encodeURIComponent(p.id)}`)).timeline.moments.filter((m) => m.matchId === matchId && m.kind !== "support").map((m) => ({ ...m, by: p.firstName }))));
  const all: Array<Moment & { by: string }> = theirs.flat().sort((a, b) => (a.at < b.at ? -1 : 1));
  return all.length ? el("ol", "moments", ...all.map((m) => el("li", "", el("strong", "", m.by), el("span", "", m.what), el("small", "", m.when)))) : el("p", "hint", "Nothing on record from either of them.");
}
