/** What was said, as something you can look at and tap. Built with textContent: names are data. */
import { dayOf, minuteOf } from "@rally/domain/availability";
import type { Player } from "@rally/domain/match";
import type { Card, Facts, Memory } from "@rally/domain/voice/brain";
import { sayLevel, standingLabel, upper } from "@rally/domain/voice/speech";

type Tap = (words: string) => void;
/** Every spoken action has a button, and the button says the words. */
export type Choice = [label: string, words: string];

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
function when(slot: number, f: Facts): string {
  const d = dayOf(slot);
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const day = d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${names[(f.todayWeekday + d) % 7]}${d >= 7 ? " next week" : ""}`;
  return `${day}, ${clock(minuteOf(slot))}`;
}

/** The first button is the filled one. There is never more than one on screen. */
const buttons = (tap: Tap, choices: Choice[], filled = true) => el("div", "choices", ...choices.map(([label, words], i) => {
  const b = el("button", filled && i === 0 ? "main" : "quiet", label);
  b.type = "button";
  b.onclick = () => tap(words);
  return b;
}));

const court = (id: string, f: Facts) => f.courts.find((c) => c.id === id)?.name ?? "";
const person = (p: Player, f: Facts, slot: number, courtId: string, note = "") => [
  el("div", "who", el("h2", "", p.firstName), el("span", p.commitment.standing === "reliable" ? "mark earned" : "mark", standingLabel(p.commitment))),
  el("p", "level", upper(sayLevel(p.rating.mu - f.me.rating.mu))),
  el("p", "when", when(slot, f)),
  el("p", "where", `${court(courtId, f)} · about ${Math.max(5, Math.round(p.travelMinutes / 5) * 5)} min`),
  ...(note ? [el("p", "note", note)] : []),
];

/** A match both people said yes to: the thing worth keeping, so it looks like a ticket. */
function ticket(p: Player, slot: number, courtId: string, f: Facts, tap: Tap): HTMLElement {
  const date = new Date((f.today + dayOf(slot)) * 86_400_000);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(date);
  return el("article", "card ticket",
    el("div", "stub", el("p", "", part({ weekday: "short" })), el("p", "date", part({ day: "numeric" })), el("p", "", part({ month: "short" }))),
    el("div", "seat", el("p", "level", "You're on with"), el("h2", "", p.firstName), el("p", "when", clock(minuteOf(slot))), el("p", "where", court(courtId, f)),
      el("p", "note", "You both confirm the evening before."), buttons(tap, [["Can't make it", "I can't make it"]], false)));
}

export function render(card: Card, memory: Memory, f: Facts, tap: Tap): HTMLElement | null {
  const who = (id: string) => f.players.find((p) => p.id === id);
  const pending = memory.pending;
  switch (card.show) {
    case "offer": return el("article", "card", ...person(card.offer.player, f, card.offer.slot, card.offer.court.id),
      buttons(tap, [[`Ask ${card.offer.player.firstName}`, "yes"], ["Someone else", "someone else"]]));
    case "asked": { const p = who(card.playerId); return p ? el("article", "card", ...person(p, f, card.slot, card.courtId, `Asked. Waiting for ${p.firstName}.`)) : null; }
    case "match": {
      const m = f.matches.find((x) => x.id === card.matchId), p = m && who(m.opponentId);
      if (!m || !p) return null;
      if (pending?.kind === "cancel") return el("article", "card", ...person(p, f, m.slot, m.courtId), buttons(tap, [["Keep it", "keep it"], ["Cancel it", "cancel it"]]));
      if (m.state === "scheduled") return ticket(p, m.slot, m.courtId, f, tap);
      return m.state === "incoming"
        ? el("article", "card", ...person(p, f, m.slot, m.courtId, "Wants to play you"), buttons(tap, [["I'm in", "yes"], ["Can't make it", "no"]]))
        : el("article", "card", ...person(p, f, m.slot, m.courtId, `Waiting for ${p.firstName}`), buttons(tap, [["Can't make it", "I can't make it"]], false));
    }
    case "saved": {
      const { item } = card;
      const m = "matchId" in item ? f.matches.find((x) => x.id === item.matchId) : undefined;
      const p = who(item.what === "ask" ? item.playerId : m?.opponentId ?? "");
      const at = item.what === "ask" ? { slot: item.slot, court: p?.courtId ?? "" } : item.what === "accept" && m ? { slot: m.slot, court: m.courtId } : null;
      const action = item.what === "ask" ? `Ask ${p?.firstName ?? ""}` : item.what === "accept" ? "I'm in" : item.what === "score" ? "Send score" : "Invite";
      return el("article", "card", el("p", "level", `Saved while you drove${f.saved.length > 1 ? `, 1 of ${f.saved.length}` : ""}`),
        ...(at && p ? person(p, f, at.slot, at.court) : [el("h2", "", item.what === "score" && p ? `Score against ${p.firstName}` : "Invite a friend")]),
        ...(item.what === "score" ? [el("p", "score", sets(item.sets))] : []),
        buttons(tap, [[action, "yes"], ["Drop it", "no"]]));
    }
    case "availability": {
      const asking = pending?.kind === "availability";
      return el("article", "card", el("h2", "", "Your free time"), el("p", "when", upper(card.says)),
        asking ? buttons(tap, [["Save it", "yes"], ["Change it", "no"]]) : el("p", "note", "Saved. You can change it any time by saying so."));
    }
    case "score": {
      const again = pending?.kind === "find" && pending.playerId ? who(pending.playerId) : undefined;
      return el("article", "card", el("h2", "", card.won ? "You won" : "They won"), el("p", "score", sets(card.sets)),
        ...(pending?.kind === "score" ? [buttons(tap, [["Send score", "yes"], ["Fix it", "no"]])]
          : [el("p", "note", "Sent. Counts once they agree."), ...(again ? [buttons(tap, [[`Play ${again.firstName} again`, "yes"], ["Not now", "no"]])] : [])]));
    }
    case "my_record": {
      const { standing, played, own } = f.me.commitment;
      const bar = el("div", "bar", el("i")); (bar.firstChild as HTMLElement).style.width = `${own.counted ? (own.kept / own.counted) * 100 : 0}%`;
      return el("article", "card", el("div", "who", el("h2", "", "Your record"), el("span", standing === "reliable" ? "mark earned" : "mark", standingLabel(f.me.commitment))),
        el("p", "when", `Kept ${own.kept} of ${own.counted}`), bar,
        el("p", "note", `Only you see misses. Other players see ${standing === "reliable" ? `Reliable and ${played} matches` : `${played} matches`}.`));
    }
    case "help": case "none": return null;
  }
}
const sets = (s: Array<[number, number]>) => s.map(([a, b]) => `${a}–${b}`).join("  ");

/** Questions with no card still get buttons: anything you can say, you can tap. */
export function quickReplies(memory: Memory, f: Facts): Choice[] | null {
  const p = memory.pending;
  switch (p?.kind) {
    case "block": return [["Yes, stop matching us", "yes"], ["No", "no"]];
    case "who_to_block": return [...f.players.map((x): Choice => [x.firstName, x.firstName]), ["Never mind", "never mind"]];
    case "find": return [["Yes", "yes"], ["Not now", "no"]];
    case "scoring": return p.won === null ? [["I won", "I won"], ["I lost", "I lost"]] : [];
    default: return null;
  }
}

/** Made once, so what someone has typed survives the next thing they say. */
export function inviteCard(): HTMLElement {
  const box = el("textarea"); box.id = "invite"; box.rows = 3; box.setAttribute("aria-label", "Your message");
  box.value = `I'm using Rally to find tennis matches nearby. Want to play this week? ${location.origin}`;
  const go = el("button", "main", "share" in navigator ? "Send it" : "Copy message"); go.type = "button";
  go.onclick = async () => {
    try {
      if ("share" in navigator) return void await navigator.share({ text: box.value });
      await (navigator as Navigator).clipboard.writeText(box.value); go.textContent = "Copied";
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) { box.select(); go.textContent = "Selected, now copy"; } }
  };
  return el("article", "card", el("h2", "", "Invite a friend"), box, el("p", "note", "You send it, to whoever you choose."), el("div", "choices", go));
}
