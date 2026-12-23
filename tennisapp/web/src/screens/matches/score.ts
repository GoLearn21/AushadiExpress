/**
 * Court Mode: the score, in the sun, with one hand, with or without signal. Light whatever the phone
 * is set to. What is entered is kept on every tap, and leaves through the outbox.
 */
import type { ScoreReport } from "@rally/domain/canon";
import { plausible, scoreWords, winner } from "@rally/domain/score";
import type { MatchList, Ticket } from "@rally/domain/wire";
import { Refused, Unreachable } from "../../api.js";
import type { Screen } from "../../app.js";
import { keep, kept } from "../../cache.js";
import type { Unsent } from "../../outbox.js";
import { button, choose, el, link, page } from "../../ui.js";
import { waiting } from "../account/parts.js";
import { againCard } from "./again.js";
import { games, line, pathOf } from "./parts.js";
import { state, requestNo } from "./queue.js";
import { headline, resultParts, type ScoreSoFar } from "./result.js";

type Feel = "tougher" | "same" | "easier";
type End = "completed" | "unfinished" | "they_stopped" | "i_stopped";
type Cell = number | null;
type Draft = { sets: Array<[Cell, Cell]>; end: End; feel: Feel | null };
/** What the server takes: my games first. */
type Mine = { outcome: "completed" | "unfinished"; sets: Array<[number, number]> } | { outcome: "retired"; sets: Array<[number, number]>; whoStopped: "me" | "them" };
type Body = { score: Mine; feel?: Feel; sure?: true };

const FEELS = [{ value: "tougher", label: "Tougher" }, { value: "same", label: "About the same" }, { value: "easier", label: "Easier" }] as const;
const MOST_SETS = 5;
/** The same thing in the server's own shape, with me as side 0, so both ends share one set of rules. */
const reportOf = (m: Mine): ScoreReport => (m.outcome === "retired" ? { outcome: "retired", sets: m.sets, side: m.whoStopped === "me" ? 0 : 1 } : m);
const swap = (m: Mine): Mine => {
  const sets = m.sets.map(([a, b]): [number, number] => [b, a]);
  return m.outcome === "retired" ? { ...m, sets, whoStopped: m.whoStopped === "me" ? "them" : "me" } : { ...m, sets };
};
const outcome = (r: ScoreReport) => { const w = winner(r); return w === null ? null : w === 0; };

export const score: Screen = async (root, { app, params, signal }) => {
  const id = params.id!, path = pathOf(id), drafts = `draft:${id}`, back = `/match/${id}`;
  const html = document.documentElement, was = html.dataset.theme;
  html.dataset.theme = "light";
  signal.addEventListener("abort", () => { if (was) html.dataset.theme = was; else delete html.dataset.theme; }, { once: true });

  let them = "them", showing: "queued" | "other" = "other", latest = 0;
  // While it waits, this screen is about the waiting. Anything they are typing is left alone.
  app.outbox.watch(() => { if (showing === "queued") void show(); }, signal);
  page(root, { title: "Score", back }, waiting());
  await show();

  async function show(notice?: string): Promise<void> {
    const mine = ++latest, stop = () => signal.aborted || mine !== latest;
    const e = (await app.outbox.list()).find((x) => x.matchId === id);
    if (stop()) return;
    if (e) { them = e.name; return queued(e); }
    const sent = showing === "queued"; showing = "other";
    let t: Ticket, s: ScoreSoFar, fresh = true;
    try { [t, s] = await Promise.all([app.api.get<Ticket>(path, signal), app.api.get<ScoreSoFar>(`${path}/score`, signal)]); keep(path, t); }
    catch (x) {
      if (!(x instanceof Unreachable) || stop()) throw x;
      if (sent) return void page(root, { title: "Score sent", back, lead: "I'll show you what they say when you're back online." }, link("/matches", "All matches", "quiet"));
      const old = kept<Ticket>(path)?.value ?? Object.values(kept<MatchList>("/v1/matches")?.value ?? {}).flat().find((m) => m.id === id);
      if (!old) throw x;
      t = old; s = { mine: null, theirs: null, settled: null }; fresh = false;
    }
    if (stop()) return;
    them = t.opponent.firstName;
    if (s.mine || s.settled) keep(drafts, null);

    if (s.settled) return settled(t, s.settled);
    if (s.mine && s.theirs) return void page(root, { title: "Your scores don't match", back, lead: "A person will look. You don't need to do anything." },
      el("article", "card", el("p", "level", "You said"), games(s.mine.words)), el("article", "card", el("p", "level", `${them} said`), games(s.theirs.words)));
    if (s.mine) return void page(root, { title: "Score sent", back, lead: `Waiting for ${them} to agree.` },
      el("article", "card result", el("h2", "", headline(them, outcome(s.mine.report))), games(s.mine.words)), button("Fix the score", () => enter()));
    if (fresh && !t.actions.includes("report_score")) return void page(root, { title: t.headline, back, lead: t.kind === "hit" ? "That one was just a hit, so there's no score." : "There's no score to send for this match right now." }, link(back, "See the match", "main wide"));
    if (s.theirs) return theirs(s.theirs, notice);
    enter(notice);
  }

  async function send(body: Body | { seen: string; feel?: Feel }, words: string, how = "score") {
    showing = "queued";
    await app.outbox.put({ matchId: id, path: `${path}/${how}`, body, name: them, words });
    // Usually it is there and back before anyone could read "Sending".
    await Promise.race([app.outbox.flush(), new Promise((ok) => setTimeout(ok, 700))]);
    await show();
  }
  function feeling(picked: Feel | null, set: (f: Feel) => void): HTMLElement {
    return el("div", "feel", choose("How did it feel?", "feel", [...FEELS], picked, set, "chips"), el("p", "hint", `Skip it if you like. ${them} never sees this.`));
  }

  // They have sent it ------------------------------------------------------------------------------
  function theirs(s: NonNullable<ScoreSoFar["theirs"]>, notice?: string) {
    const won = outcome(s.report); let feel: Feel | null = null;
    page(root, { title: won === null ? `${them} sent the score` : `${them} says you ${won ? "won" : "lost"}`, back, lead: notice ?? "Is that right?" },
      el("article", "card result", el("p", "level", "Your games first"), games(s.words)),
      feeling(null, (f) => { feel = f; }),
      el("div", "acts", button("That's right", () => send({ seen: s.seen, ...(feel && { feel }) }, s.words, "score/agree"), { kind: "main" }), button("No, enter mine", () => enter())));
    scrollTo(0, 0);
  }

  // Entering it ------------------------------------------------------------------------------------
  function enter(notice?: string) {
    const d: Draft = kept<Draft | null>(drafts)?.value ?? { sets: [[null, null], [null, null]], end: "completed", feel: null };
    let at = 0, big = false;
    const save = () => keep(drafts, d), who = (side: number) => (side ? them : "you"), name = (i: number) => `Set ${Math.floor(i / 2) + 1}, ${who(i % 2)}`;
    const value = (i: number) => d.sets[Math.floor(i / 2)]![i % 2 as 0 | 1];
    const empty = () => { const i = d.sets.flat().indexOf(null); return i < 0 ? d.sets.length * 2 - 1 : i; };

    const board = el("div", "board"), pad = el("div", "pad"), heard = el("p", "unseen"), wrong = el("p", "wrong", notice ?? ""), now = el("p", "now");
    heard.setAttribute("role", "status"); wrong.setAttribute("role", "alert"); pad.setAttribute("role", "group"); now.id = "pad-for"; pad.setAttribute("aria-labelledby", now.id);
    let cells: HTMLButtonElement[] = [];
    const refresh = () => {
      cells.forEach((c, i) => { const v = value(i); c.textContent = v === null ? "–" : String(v); c.setAttribute("aria-label", `${name(i)}: ${v ?? "empty"}`); c.setAttribute("aria-pressed", String(i === at)); });
      now.textContent = `${name(at)}`;
    };
    const lay = () => {
      cells = d.sets.flat().map((_, i) => { const c = el("button", "cell"); c.type = "button"; c.onclick = () => { at = i; refresh(); }; return c; });
      const more = button("Add a set", () => { d.sets.push([null, null]); at = d.sets.length * 2 - 2; save(); lay(); cells[at]!.focus(); }, { kind: "plain" });
      const fewer = button(`Remove set ${d.sets.length}`, () => { d.sets.pop(); at = Math.min(at, d.sets.length * 2 - 1); save(); lay(); cells[at]!.focus(); }, { kind: "plain" });
      board.replaceChildren(el("span", ""), el("span", "side", "You"), el("span", "side", them), ...d.sets.flatMap((_, s) => [el("span", "set", `Set ${s + 1}`), cells[s * 2]!, cells[s * 2 + 1]!]),
        el("div", "sets", ...(d.sets.length < MOST_SETS ? [more] : []), ...(d.sets.length > 1 ? [fewer] : [])));
      refresh();
    };
    const key = (text: string, label: string, act: () => void) => { const b = el("button", "key", text); b.type = "button"; b.setAttribute("aria-label", label); b.onclick = act; return b; };
    const tap = (n: Cell) => {
      d.sets[Math.floor(at / 2)]![at % 2 as 0 | 1] = n; wrong.textContent = "";
      const said = `${name(at)} ${n ?? "empty"}.`;
      if (n !== null && at < d.sets.length * 2 - 1) at++;
      save(); refresh(); heard.textContent = `${said} Next, ${name(at)}.`;
      if (big) { big = false; keys(); pad.querySelector("button")!.focus({ preventScroll: true }); }
    };
    const turn = (to: boolean) => () => { big = to; keys(); pad.querySelector("button")!.focus({ preventScroll: true }); };
    const keys = () => pad.replaceChildren(...(big
      ? [...Array.from({ length: 13 }, (_, i) => key(String(i + 8), `${i + 8} games`, () => tap(i + 8))), key("0–7", "Numbers up to 7", turn(false))]
      : [...Array.from({ length: 8 }, (_, n) => key(String(n), `${n} games`, () => tap(n))), key("8+", "Numbers from 8", turn(true)), key("Clear", "Clear this number", () => tap(null))]));

    const next = () => {
      const filled = d.sets.filter(([a, b]) => a !== null || b !== null), half = d.sets.findIndex(([a, b]) => (a === null) !== (b === null));
      if (!filled.length) return void (wrong.textContent = "Tap how many games you each won.");
      if (half >= 0) { at = d.sets[half]![0] === null ? half * 2 : half * 2 + 1; refresh(); return void (wrong.textContent = `Set ${half + 1} needs a number for ${who(at % 2)}.`); }
      const sets = filled as Array<[number, number]>;
      const mine: Mine = d.end === "completed" || d.end === "unfinished" ? { outcome: d.end, sets } : { outcome: "retired", sets, whoStopped: d.end === "i_stopped" ? "me" : "them" };
      if (!plausible(reportOf(mine))) return void (wrong.textContent = "That isn't a finished score. Check each set, or say below how it ended.");
      check(mine, d);
    };
    at = empty(); lay(); keys();
    page(root, { title: "The score", back }, el("div", "court-mode",
      el("div", "card", board), now, pad, wrong, heard,
      button("Next", next, { kind: "main" }),
      choose("How did it end?", "end", [{ value: "completed", label: "We finished" }, { value: "unfinished", label: "Ran out of court" }, { value: "they_stopped", label: "They stopped early" }, { value: "i_stopped", label: "I stopped early" }], d.end, (v) => { d.end = v; wrong.textContent = ""; save(); }, "chips")));
    scrollTo(0, 0);
  }

  /** In words, before it goes: this is where a score the wrong way round gets noticed. */
  function check(mine: Mine, d: Draft) {
    const r = reportOf(mine), words = scoreWords(r, 0);
    page(root, { title: headline(them, outcome(r)), back, lead: "Is that right?" },
      el("article", "card result", el("p", "level", "Your games first"), games(words)),
      feeling(d.feel, (f) => { d.feel = f; keep(drafts, d); }),
      el("div", "acts", button("Send", () => send({ score: mine, ...(d.feel && { feel: d.feel }) }, words), { kind: "main" }), button("Change it", () => enter())));
    scrollTo(0, 0);
  }

  // On its way, or turned down -----------------------------------------------------------------------
  async function queued(e: Unsent): Promise<void> {
    showing = "queued";
    const body = JSON.parse(e.body) as Body, drop = async (say?: string) => { showing = "other"; await app.outbox.drop(e.n); await show(say); };
    if (e.refused?.code === "score_changed") return drop(`${them} has just changed the score. Is this right?`);
    if (e.refused?.code === "score_reversed") {
      const won = outcome(reportOf(body.score)), other = swap(body.score), otherWords = scoreWords(reportOf(other), 0);
      return void page(root, { title: won === null ? "You two have it the other way round" : `You've both said you ${won ? "won" : "lost"}`, back, lead: `${them} sent the same games the other way round. Which is right?` },
        el("article", "card", el("p", "level", won === null ? "The other way round" : won ? `${them} won` : "You won"), games(otherWords), el("div", "choices", button("Swap mine to this", () => send({ ...body, score: other }, otherWords), { kind: "main" }))),
        el("article", "card", el("p", "level", "What you sent"), games(e.words), el("p", "note", "If you're sure, a person will look at both."), el("div", "choices", button("Mine is right", () => send({ ...body, sure: true }, e.words)))));
    }
    if (e.refused) return void page(root, { title: "That score didn't go through", back, lead: e.refused.say },
      el("article", "card", games(e.words)), ...requestNo(e), el("div", "acts", button("See where it stands", () => drop(), { kind: "main" })));
    const { title, say } = state(app, e);
    // Drawn again only if it says something new, so a retry doesn't take the button from under them.
    if (root.querySelector("h1")?.textContent === title) return;
    page(root, { title, back, lead: say }, el("article", "card result", games(e.words)), ...line("hint", "You can close Rally. It goes the next time you open it with signal."), ...requestNo(e),
      el("div", "acts", button("Try again now", () => app.outbox.flush(), { kind: "main" }), ...("score" in body ? [button("Change it", () => { showing = "other"; enter(); })] : [])));
  }

  async function settled(t: Ticket, s: NonNullable<ScoreSoFar["settled"]>) {
    const [card, ...rest] = resultParts(t, s), next = el("div", "queue");
    page(root, { title: "Score agreed", back }, card!, next);
    const rematch = await againCard(app, t, signal);
    if (!signal.aborted) next.replaceChildren(...(rematch ? [rematch] : []), ...rest);
  }
};
