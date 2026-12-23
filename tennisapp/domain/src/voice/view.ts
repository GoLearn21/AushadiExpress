/**
 * One turn, as the screen gets it: words to show, one card, and the buttons for it. This is all a
 * phone ever receives. Rates, schedules, other candidates and the conversation's memory stay behind.
 * The demo builds it in the browser; the real thing builds it on the server. Same function.
 */
import { dayOf, minuteOf } from "../availability.js";
import type { Player } from "../match.js";
import { expecting, type Card, type Effect, type Facts, type Memory } from "./brain.js";
import { sayLevel, standingLabel, upper } from "./speech.js";
import type { Expecting } from "./understand.js";

/** Every spoken action has a button, and the button says the words. */
export type Choice = [label: string, words: string];
export type PersonView = { name: string; standing: string; earned: boolean; level: string; photo: string | null };
export type WhenView = { text: string; clock: string; weekday: string; day: string; month: string };
export type CardView = {
  kind: "offer" | "asked" | "incoming" | "waiting" | "ticket" | "cancelling" | "saved" | "availability" | "score" | "record";
  title: string;
  /** A small line above or beside the title. */
  over?: string;
  /** The one fact this card is about, when it isn't a person. */
  line?: string;
  person?: PersonView;
  when?: WhenView;
  where?: string;
  score?: string;
  note?: string;
  bar?: { kept: number; counted: number };
  matchId?: string;
  choices: Choice[];
  /** Whether the first choice is the filled button. */
  filled: boolean;
};
export type Turn = {
  /** Sent back with the next thing said, so words meant for this screen never answer a later one. */
  turn: number;
  heard: string | null;
  say: string;
  brief: string;
  card: CardView | null;
  chips: Choice[];
  expecting: Expecting;
  driving: boolean;
  saved: number;
  /** Things only the phone can do. */
  end: boolean;
  invite: boolean;
};

const clock = (minute: number) => {
  const h = Math.floor(minute / 60), m = minute % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};
export function viewWhen(slot: number, f: Pick<Facts, "today" | "todayWeekday">): WhenView {
  const d = dayOf(slot), date = new Date((f.today + d) * 86_400_000);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(date);
  const weekday = part({ weekday: "short" });
  const day = d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${weekday}${d >= 14 ? " in two weeks" : d >= 7 ? " next week" : ""}`;
  return { text: `${day}, ${clock(minuteOf(slot))}`, clock: clock(minuteOf(slot)), weekday, day: part({ day: "numeric" }), month: part({ month: "short" }) };
}
const sets = (s: Array<[number, number]>) => s.map(([a, b]) => `${a}–${b}`).join("  ");
const near = (minutes: number) => `about ${Math.max(5, Math.round(minutes / 5) * 5)} min`;

export type Photos = (playerId: string) => string | null;

export function viewCard(card: Card, memory: Memory, f: Facts, photos: Photos = () => null): CardView | null {
  const who = (id: string) => f.players.find((p) => p.id === id);
  const court = (id: string) => f.courts.find((c) => c.id === id)?.name ?? "";
  const pending = memory.pending;
  const person = (p: Player, slot: number, courtId: string) => ({
    title: p.firstName,
    person: { name: p.firstName, standing: standingLabel(p.commitment), earned: p.commitment.standing === "reliable", level: upper(sayLevel(p.rating.mu - f.me.rating.mu)), photo: photos(p.id) },
    when: viewWhen(slot, f), where: `${court(courtId)} · ${near(p.travelMinutes)}`,
  });
  switch (card.show) {
    case "offer": {
      const { player: p, slot, court: at } = card.offer;
      return { kind: "offer", ...person(p, slot, at.id), choices: [[`Ask ${p.firstName}`, "yes"], ["Someone else", "someone else"]], filled: true };
    }
    case "asked": {
      const p = who(card.playerId);
      return p ? { kind: "asked", ...person(p, card.slot, card.courtId), note: `Asked. Waiting for ${p.firstName}.`, choices: [], filled: false } : null;
    }
    case "match": {
      const m = f.matches.find((x) => x.id === card.matchId), p = m && who(m.opponentId);
      if (!m || !p) return null;
      const base = { ...person(p, m.slot, m.courtId), matchId: m.id };
      if (pending?.kind === "cancel") return { kind: "cancelling", ...base, choices: [["Keep it", "keep it"], ["Cancel it", "cancel it"]], filled: true };
      if (m.state === "scheduled") return { kind: "ticket", ...base, over: "You're on with", where: court(m.courtId), note: "You both confirm the evening before.", choices: [["Can't make it", "I can't make it"]], filled: false };
      return m.state === "incoming"
        ? { kind: "incoming", ...base, note: "Wants to play you", choices: [["I'm in", "yes"], ["Can't make it", "no"]], filled: true }
        : { kind: "waiting", ...base, note: `Waiting for ${p.firstName}`, choices: [["Can't make it", "I can't make it"]], filled: false };
    }
    case "saved": {
      const { item } = card;
      const m = "matchId" in item ? f.matches.find((x) => x.id === item.matchId) : undefined;
      const p = who(item.what === "ask" ? item.playerId : m?.opponentId ?? "");
      const at = item.what === "ask" ? { slot: item.slot, court: p?.courtId ?? "" } : item.what === "accept" && m ? { slot: m.slot, court: m.courtId } : null;
      const action = item.what === "ask" ? `Ask ${p?.firstName ?? ""}` : item.what === "accept" ? "I'm in" : item.what === "score" ? "Send score" : "Invite";
      return {
        kind: "saved", over: `Saved while you drove${f.saved.length > 1 ? `, 1 of ${f.saved.length}` : ""}`,
        ...(at && p ? person(p, at.slot, at.court) : { title: item.what === "score" && p ? `Score against ${p.firstName}` : "Invite a friend" }),
        ...(item.what === "score" && { score: sets(item.sets) }), choices: [[action, "yes"], ["Drop it", "no"]], filled: true,
      };
    }
    case "availability": {
      const asking = pending?.kind === "availability";
      return { kind: "availability", title: "Your free time", line: upper(card.says), choices: asking ? [["Save it", "yes"], ["Change it", "no"]] : [], filled: true,
        ...(!asking && { note: "Saved. You can change it any time by saying so." }) };
    }
    case "score": {
      const again = pending?.kind === "find" && pending.playerId ? who(pending.playerId) : undefined;
      const sending = pending?.kind === "score";
      return { kind: "score", title: card.won ? "You won" : "They won", score: sets(card.sets), matchId: card.matchId, filled: true,
        ...(!sending && { note: "Sent. Counts once they agree." }),
        choices: sending ? [["Send score", "yes"], ["Fix it", "no"]] : again ? [[`Play ${again.firstName} again`, "yes"], ["Not now", "no"]] : [] };
    }
    case "my_record": {
      const { standing, played, own } = f.me.commitment;
      return { kind: "record", title: "Your record", line: `Kept ${own.kept} of ${own.counted}`, bar: { kept: own.kept, counted: own.counted }, choices: [], filled: false,
        person: { name: "You", standing: standingLabel(f.me.commitment), earned: standing === "reliable", level: "", photo: null },
        note: `Only you see misses. Other players see ${standing === "reliable" ? `Reliable and ${played} matches` : `${played} matches`}.` };
    }
    case "help": case "none": return null;
  }
}

const STARTERS: Choice[] = [["Find me a match", "find me a match"], ["What's next?", "what's my next match"], ["My record", "how am I doing"], ["Invite a friend", "invite a friend"]];
/** Questions with no card still get buttons: anything you can say, you can tap. */
function chipsFor(card: Card, view: CardView | null, memory: Memory, f: Facts): Choice[] {
  if (f.driving || (view && card.show !== "help")) return [];
  const p = memory.pending;
  switch (p?.kind) {
    case "block": return [["Yes, stop matching us", "yes"], ["No", "no"]];
    // Only people they have actually dealt with: this list must not reveal who else is nearby.
    case "who_to_block": return [...f.players.filter((x) => f.matches.some((m) => m.opponentId === x.id)).map((x): Choice => [x.firstName, x.firstName]), ["Never mind", "never mind"]];
    case "find": return [["Yes", "yes"], ["Not now", "no"]];
    case "scoring": return p.won === null ? [["I won", "I won"], ["I lost", "I lost"]] : [];
    default: return [...(f.saved.length ? [[`Check ${f.saved.length} saved`, "what's saved"] as Choice] : []), ...STARTERS];
  }
}

export function viewTurn(turn: number, heard: string | null, r: { memory: Memory; say: string; brief: string; card: Card; effects?: Effect[] }, f: Facts, photos?: Photos): Turn {
  const card = f.driving ? null : viewCard(r.card, r.memory, f, photos);
  const did = (x: Effect["do"]) => r.effects?.some((e) => e.do === x) ?? false;
  return { turn, heard, say: r.say, brief: card ? r.brief : r.say, card, chips: chipsFor(r.card, card, r.memory, f), expecting: expecting(r.memory), driving: f.driving, saved: f.saved.length, end: did("end"), invite: did("open_invite") };
}
