/** What was said, as something you can look at and tap. Built with textContent: names are data. */
import { dayOf, minuteOf } from "@rally/domain/availability";
import type { Player } from "@rally/domain/match";
import type { Card, Facts, Memory } from "@rally/domain/voice/brain";
import { sayLevel, standingLabel, upper } from "@rally/domain/voice/speech";
import type { Draft } from "./demo.js";

type Tap = (words: string) => void;
/** Every spoken action has a button, and the button says the words. */
type Choice = [label: string, words: string];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

const clock = (minute: number) => {
  const h = Math.floor(minute / 60), m = minute % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};
export function when(slot: number, f: Facts): string {
  const d = dayOf(slot);
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const day = d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${names[(f.todayWeekday + d) % 7]}${d >= 7 ? " next week" : ""}`;
  return `${day}, ${clock(minuteOf(slot))}`;
}

const buttons = (tap: Tap, choices: Choice[]) => el("div", "choices", ...choices.map(([label, words], i) => {
  const b = el("button", i ? "quiet" : "main", label);
  b.type = "button";
  b.onclick = () => tap(words);
  return b;
}));

const person = (p: Player, f: Facts, slot: number, courtId: string, note = "") => [
  el("div", "who", el("h2", "", p.firstName), el("span", p.commitment.standing === "reliable" ? "mark earned" : "mark", standingLabel(p.commitment))),
  el("p", "level", upper(sayLevel(p.rating.mu - f.me.rating.mu))),
  el("p", "when", when(slot, f)),
  el("p", "where", `${f.courts.find((c) => c.id === courtId)?.name ?? ""} · about ${Math.max(5, Math.round(p.travelMinutes / 5) * 5)} min`),
  ...(note ? [el("p", "note", note)] : []),
];

export function render(card: Card, memory: Memory, f: Facts, tap: Tap): HTMLElement | null {
  const who = (id: string) => f.players.find((p) => p.id === id);
  switch (card.show) {
    case "offer": return el("article", "card", ...person(card.offer.player, f, card.offer.slot, card.offer.court.id),
      buttons(tap, [[`Ask ${card.offer.player.firstName}`, "yes"], ["Someone else", "someone else"]]));
    case "asked": { const p = who(card.playerId); return p ? el("article", "card", ...person(p, f, card.slot, card.courtId, `Asked. Waiting for ${p.firstName}.`)) : null; }
    case "match": {
      const m = f.matches.find((x) => x.id === card.matchId), p = m && who(m.opponentId);
      if (!m || !p) return null;
      const pending = memory.pending;
      const choices: Choice[] = pending?.kind === "cancel" ? [["Keep it", "keep it"], ["Cancel it", "cancel it"]]
        : m.state === "incoming" ? [["I'm in", "yes"], ["Can't make it", "no"]]
        : [["Can't make it", "I can't make it"]];
      const note = m.state === "incoming" ? "Wants to play you" : m.state === "asked" ? `Waiting for ${p.firstName}` : "You both confirm the evening before";
      const c = el("article", "card", ...person(p, f, m.slot, m.courtId, note), buttons(tap, choices));
      if (m.state !== "incoming" && pending?.kind !== "cancel") c.querySelector(".main")!.className = "quiet";
      return c;
    }
    case "availability": return el("article", "card", el("h2", "", "Your free time"), el("p", "note", "Saved. You can change it any time by saying so."));
    case "score": {
      const sent = memory.pending?.kind !== "score";
      return el("article", "card", el("p", "level", card.won ? "You won" : "They won"),
        el("p", "score", card.sets.map(([a, b]) => `${a}–${b}`).join("  ")),
        ...(sent ? [el("p", "note", "Sent. Counts once they agree.")] : [buttons(tap, [["Send score", "yes"], ["Fix it", "no"]])]));
    }
    case "my_record": {
      const { standing, played, own } = f.me.commitment;
      const share = own.counted ? own.kept / own.counted : 0;
      const bar = el("div", "bar", el("i")); (bar.firstChild as HTMLElement).style.width = `${share * 100}%`;
      return el("article", "card", el("div", "who", el("h2", "", "Your record"), el("span", standing === "reliable" ? "mark earned" : "mark", standingLabel(f.me.commitment))),
        el("p", "when", `Kept ${own.kept} of ${own.counted}`), bar,
        el("p", "note", `Only you see misses. Other players see ${standing === "reliable" ? `Reliable and ${played} matches` : `${played} matches`}.`));
    }
    case "help": case "none": return null;
  }
}

/** Said at the wheel, sent by a tap once parked. */
export function draftCard(drafts: Draft[], f: Facts, send: (d: Draft) => void, drop: (d: Draft) => void): HTMLElement | null {
  if (!drafts.length) return null;
  return el("article", "card", el("h2", "", "Saved while you drove"), ...drafts.map((d) => {
    const m = f.matches.find((x) => x.id === d.matchId);
    const name = f.players.find((p) => p.id === (d.playerId ?? m?.opponentId))?.firstName ?? "";
    const slot = d.slot ?? m?.slot;
    const line = d.what === "ask" ? `Ask ${name}` : d.what === "accept" ? `Say yes to ${name}` : d.what === "score" ? `Score against ${name}` : "Invite a friend";
    const yes = el("button", "main", d.what === "score" || d.what === "invite" ? "Open" : "Send"), no = el("button", "quiet", "Drop");
    yes.type = no.type = "button"; yes.setAttribute("aria-label", `Send: ${line}`); no.setAttribute("aria-label", `Drop: ${line}`);
    yes.onclick = () => send(d); no.onclick = () => drop(d);
    return el("div", "draft", el("p", "", el("b", "", line), ...(slot !== undefined && d.what !== "score" ? [el("br"), when(slot, f)] : [])), el("div", "choices", yes, no));
  }));
}

