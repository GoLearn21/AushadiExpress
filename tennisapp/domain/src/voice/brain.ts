/**
 * The conversation. A pure function: (memory, what was heard, facts) -> (memory, what to say, what to do).
 *
 * No clock, no network, no model. The same function runs in the phone for the prototype and can run
 * behind the API later. Three rules hold everywhere:
 *   1. It never invents. Every sentence comes from speech.ts over facts in `Facts`.
 *   2. A spoken yes only ASKS another player. The binding step is the evening-before confirmation,
 *      which is a tap. A misheard word therefore never commits anyone to a court.
 *   3. Anything that lets another person down needs the word itself ("cancel it"), not a bare yes.
 *   4. While driving, speech only saves. Nothing reaches another player until the person is parked,
 *      except "I'm running late", which commits nobody and is worth most from a car.
 *   5. People waiting for an answer come first. Asking is easy; answers are what a network runs out of.
 */
import { DAYS, EMPTY, dayOf, minuteOf, union, window, type Mask } from "../availability.js";
import type { Commitment } from "../commitment.js";
import { rank, type Court, type Offer, type Player, type Seeker } from "../match.js";
import { DONT_KNOW, sayClock, sayDay, sayLevel, sayOffer, sayRating, saySets, saySlot, sayStanding, sayStandingShort, sayTravel, sayWelcomeBack, upper, word } from "./speech.js";
import { understand, type Expecting, type Intent, type When } from "./understand.js";

export type Match = { id: string; opponentId: string; slot: number; courtId: string; state: "incoming" | "asked" | "scheduled" | "awaiting_score" };

export type Facts = {
  todayWeekday: number;
  nowMinute: number;
  darkAtMinute: number;
  maxTravelMinutes: number;
  slotsNeeded: number;
  me: Seeker & { commitment: Commitment };
  driving: boolean;
  /** Things said at the wheel that are waiting for a tap. */
  savedCount: number;
  players: Player[];
  courts: Court[];
  matches: Match[];
};

type Pending =
  | { kind: "offer"; offer: Offer }
  | { kind: "incoming"; matchId: string }
  | { kind: "cancel"; matchId: string }
  | { kind: "availability"; when: When }
  | { kind: "score"; matchId: string; won: boolean; sets: Array<[number, number]> };

export type Memory = {
  pending: Pending | null;
  /** The last person talked about, so "are they reliable?" works after a yes. */
  about: string | null;
  asked: { when: When | null; maxMiles: number | null };
  passedOn: string[];
  lastSaid: string;
  misses: number;
};
export const FRESH: Memory = { pending: null, about: null, asked: { when: null, maxMiles: null }, passedOn: [], lastSaid: "", misses: 0 };

export type Effect =
  | { do: "ask_player"; playerId: string; slot: number; courtId: string }
  | { do: "accept_ask"; matchId: string }
  | { do: "decline_ask"; matchId: string }
  | { do: "save_for_later"; what: "ask" | "accept" | "score" | "invite"; matchId?: string; playerId?: string; slot?: number }
  | { do: "driving"; on: boolean }
  | { do: "save_availability"; mask: Mask }
  | { do: "cancel_match"; matchId: string }
  | { do: "tell_running_late"; matchId: string; minutes: number | null }
  | { do: "submit_score"; matchId: string; won: boolean; sets: Array<[number, number]> }
  | { do: "keep_looking"; mask: Mask | null }
  | { do: "open_invite" }
  | { do: "end" };

export type Card =
  | { show: "offer"; offer: Offer }
  | { show: "asked"; playerId: string; slot: number; courtId: string }
  | { show: "match"; matchId: string }
  | { show: "availability"; mask: Mask }
  | { show: "score"; matchId: string; won: boolean; sets: Array<[number, number]> }
  | { show: "my_record" }
  | { show: "help" }
  | { show: "none" };

export type Reply = { memory: Memory; say: string; card: Card; effects: Effect[]; heardAs: Intent["kind"] };

export const HELLO = "Hi. When do you want to play?";
export const HELP = "Try: find me a match Saturday morning. Or: what's my next match. Or: I'm free Tuesday after six.";

/** What the app says when it opens: first anyone waiting on you, then the open question. */
export function greet(f: Facts): { memory: Memory; say: string; card: Card } {
  const waiting = incomingAsk(f);
  if (!waiting) return { memory: { ...FRESH, lastSaid: HELLO }, say: HELLO, card: { show: "none" } };
  const say = `Hi. ${waiting.say}`;
  return { memory: { ...FRESH, pending: { kind: "incoming", matchId: waiting.match.id }, about: waiting.match.opponentId, lastSaid: say }, say, card: { show: "match", matchId: waiting.match.id } };
}

function incomingAsk(f: Facts): { match: Match; say: string } | null {
  const match = f.matches.filter((x) => x.state === "incoming").sort((a, b) => a.slot - b.slot)[0];
  const them = match && f.players.find((p) => p.id === match.opponentId);
  const at = match && f.courts.find((c) => c.id === match.courtId);
  if (!match || !them || !at) return null;
  return { match, say: `${them.firstName} wants to play ${saySlot(match.slot, f.todayWeekday)}, ${at.name}. ${upper(sayStandingShort(them.commitment))}. Can you make it?` };
}

export function expecting(m: Memory): Expecting {
  return m.pending === null ? "anything" : m.pending.kind === "cancel" ? "cancel_confirmation" : "yes_or_no";
}

/** A spoken "when" as slots. "At nine" asks for exactly nine; "morning" asks for the whole morning. */
export function toMask(when: When, slotsNeeded: number): Mask {
  const days = when.days ?? Array.from({ length: 14 }, (_, d) => d);
  const [from, to] = when.exactStart !== undefined
    ? [when.exactStart, when.exactStart + slotsNeeded * 30]
    : [when.fromMinute, when.toMinute];
  return union(days.filter((d) => d < DAYS).map((d) => window(d, from, to)));
}

export function respond(memory: Memory, heard: string, f: Facts): Reply {
  const names = f.players.map((p) => p.firstName);
  const intent = understand(heard, { todayWeekday: f.todayWeekday, nowMinute: f.nowMinute, expecting: expecting(memory), names });
  const m: Memory = { ...memory, misses: 0 };
  const player = (id: string | null) => f.players.find((p) => p.id === id) ?? null;
  const court = (id: string) => f.courts.find((c) => c.id === id) ?? null;

  const reply = (say: string, over: Partial<Memory> = {}, card: Card = { show: "none" }, effects: Effect[] = []): Reply => ({
    memory: { ...m, ...over, lastSaid: say }, say, card, effects, heardAs: intent.kind,
  });

  const upcoming = f.matches.filter((x) => x.state === "asked" || x.state === "scheduled");
  const next = [...upcoming].sort((a, b) => a.slot - b.slot)[0] ?? null;
  const played = f.matches.find((x) => x.state === "awaiting_score") ?? null;

  const offerNext = (asked: Memory["asked"], passedOn: string[], lead = ""): Reply => {
    const busy = union(upcoming.map((x) =>
      window(dayOf(x.slot), minuteOf(x.slot) - 60, minuteOf(x.slot) + f.slotsNeeded * 30 + 60)));
    const already = new Set([...passedOn, ...f.matches.filter((x) => x.state === "asked" || x.state === "incoming").map((x) => x.opponentId)]);
    const me: Seeker = { ...f.me, free: f.me.free & ~busy, preferred: f.me.preferred & ~busy };
    const open = f.players.filter((p) => !already.has(p.id));
    const travel = asked.maxMiles !== null ? Math.min(f.maxTravelMinutes, asked.maxMiles * 3) : f.maxTravelMinutes;
    const find = (mask: Mask | null) => rank(me, open, new Map(f.courts.map((c) => [c.id, c])), {
      asked: mask === null ? null : mask & ~busy, maxTravelMinutes: travel, slotsNeeded: f.slotsNeeded,
      darkAtMinute: f.darkAtMinute, nowSlot: Math.floor(f.nowMinute / 30),
    })[0] ?? null;

    const wanted = asked.when ? toMask(asked.when, f.slotsNeeded) : null;
    let offer = find(wanted);
    let opening = lead;
    if (!offer && asked.when) {
      // Say plainly that the request didn't fit, then give the closest real option.
      const sameDays = asked.when.days ? find(toMask({ days: asked.when.days, fromMinute: 360, toMinute: 1320 }, f.slotsNeeded)) : null;
      offer = sameDays ?? find(null);
      if (offer) opening = `${lead}Nobody${passedOn.length ? " else" : ""} fits that time. Closest I have: `;
    }
    if (!offer) {
      return reply(
        `${passedOn.length ? "That's everyone who fits right now" : "Nobody near you fits yet"}. I'll keep looking and tell you when someone does. Know someone who'd play? Say invite a friend.`,
        { pending: null, asked, passedOn }, { show: "none" }, [{ do: "keep_looking", mask: wanted }]);
    }
    return reply(opening + sayOffer(offer, f.todayWeekday), { pending: { kind: "offer", offer }, about: offer.player.id, asked, passedOn }, { show: "offer", offer });
  };

  const keep = (): Card =>
    m.pending?.kind === "offer" ? { show: "offer", offer: m.pending.offer }
    : m.pending && "matchId" in m.pending ? { show: "match", matchId: m.pending.matchId }
    : { show: "none" };
  const PARKED = "Saved. I'll have it ready when you're parked.";
  /** After answering one ask, go straight to the next person waiting. */
  const thenWaiting = (say: string, answeredId: string, effects: Effect[]): Reply => {
    const more = incomingAsk({ ...f, matches: f.matches.filter((x) => x.id !== answeredId) });
    return more
      ? reply(`${say} ${more.say}`, { pending: { kind: "incoming", matchId: more.match.id }, about: more.match.opponentId }, { show: "match", matchId: more.match.id }, effects)
      : reply(say, { pending: null }, { show: "match", matchId: answeredId }, effects);
  };

  switch (intent.kind) {
    case "start_over": return { ...greet(f), effects: [], heardAs: intent.kind };
    case "stop": return reply("Okay. Tap when you want me.", { pending: null }, { show: "none" }, [{ do: "end" }]);
    case "repeat": return { ...reply(m.lastSaid || HELLO), card: keep() };
    case "help": return reply(HELP, {}, { show: "help" });

    case "find": {
      // "Yes, but Sunday" keeps the distance limit; a fresh request replaces everything.
      const revising = m.pending?.kind === "offer";
      return offerNext({ when: intent.when, maxMiles: intent.maxMiles ?? (revising ? m.asked.maxMiles : null) }, revising ? m.passedOn : []);
    }

    case "another": {
      if (m.pending?.kind !== "offer") return offerNext(m.asked, m.passedOn);
      return offerNext(m.asked, [...m.passedOn, m.pending.offer.player.id]);
    }

    case "yes": {
      const p = m.pending;
      if (!p) return reply(HELLO);
      if (p.kind === "offer") {
        const { player: them, slot, court: at } = p.offer;
        if (f.driving) return reply(PARKED, { pending: null, about: them.id }, { show: "none" }, [{ do: "save_for_later", what: "ask", playerId: them.id, slot }]);
        return reply(
          `Asked. ${them.firstName}, ${saySlot(slot, f.todayWeekday)}. I'll tell you when they answer. You both confirm the evening before.`,
          { pending: null, about: them.id, passedOn: [] },
          { show: "asked", playerId: them.id, slot, courtId: at.id },
          [{ do: "ask_player", playerId: them.id, slot, courtId: at.id }]);
      }
      if (p.kind === "incoming") {
        const them = player(f.matches.find((x) => x.id === p.matchId)?.opponentId ?? null);
        if (f.driving) return thenWaiting(PARKED, p.matchId, [{ do: "save_for_later", what: "accept", matchId: p.matchId }]);
        return thenWaiting(`You're on with ${them?.firstName ?? "them"}. You both confirm the evening before.`, p.matchId, [{ do: "accept_ask", matchId: p.matchId }]);
      }
      if (p.kind === "availability") {
        const mask = toMask(p.when, f.slotsNeeded);
        return reply("Saved. I'll look for matches then.", { pending: null }, { show: "availability", mask }, [{ do: "save_availability", mask }]);
      }
      if (p.kind === "score") {
        if (f.driving) return reply(PARKED, { pending: null }, { show: "none" }, [{ do: "save_for_later", what: "score", matchId: p.matchId }]);
        return reply("Sent. It counts once your opponent agrees. Want to play them again?", { pending: null },
          { show: "score", matchId: p.matchId, won: p.won, sets: p.sets },
          [{ do: "submit_score", matchId: p.matchId, won: p.won, sets: p.sets }]);
      }
      return reply("To be sure: say cancel it, or say keep it.");
    }

    case "no": {
      const p = m.pending;
      if (p?.kind === "offer") return offerNext(m.asked, [...m.passedOn, p.offer.player.id], "Okay. ");
      if (p?.kind === "incoming") return thenWaiting(f.driving ? "Okay, I'll leave that one until you're parked." : "Okay, I'll let them know.", p.matchId, f.driving ? [] : [{ do: "decline_ask", matchId: p.matchId }]);
      if (p?.kind === "cancel") return reply("Good. Your match is still on.", { pending: null }, { show: "match", matchId: p.matchId });
      if (p?.kind === "score") return reply("No problem. Tell me the score again, set by set.", { pending: null });
      if (p?.kind === "availability") return reply("Okay, not saved. When are you free?", { pending: null });
      return reply("Okay.");
    }

    case "ask": {
      const who = player(m.about);
      if (!who) return reply(DONT_KNOW + " Ask me to find you a match first.");
      const n = who.firstName;
      const nudge = m.pending?.kind === "offer" ? " Shall I ask them?" : m.pending?.kind === "incoming" ? " Can you make it?" : "";
      const at = court(who.courtId);
      if (intent.about === "commitment") {
        // Same answer whatever the reason someone has no mark: nobody's misses are ever shared.
        const rest = who.commitment.standing === "reliable" ? "" : " I add a mark once someone meets our bar, so I can't say more. You'll both confirm the evening before.";
        return reply(`${sayStanding(n, who.commitment)}.${rest}${nudge}`, {}, keep());
      }
      if (intent.about === "level") return reply(`${sayRating(n, who.rating)}. That's ${sayLevel(who.rating.mu - f.me.rating.mu)}.${nudge}`, {}, keep());
      if (intent.about === "distance") return reply(at ? `${at.name}, ${sayTravel(who.travelMinutes)}.${nudge}` : DONT_KNOW, {}, keep());
      if (intent.about === "when") {
        const slot = m.pending?.kind === "offer" ? m.pending.offer.slot : next?.opponentId === who.id ? next.slot : null;
        return reply(slot === null ? DONT_KNOW : `${upper(saySlot(slot, f.todayWeekday))}.${nudge}`, {}, keep());
      }
      return reply(`${sayRating(n, who.rating)}. ${sayStanding(n, who.commitment)}.${nudge}`, {}, keep());
    }

    case "next_match": {
      const them = next && player(next.opponentId);
      if (!next || !them) return reply("You have nothing booked. When do you want to play?");
      const where = court(next.courtId)?.name;
      return reply(`${them.firstName}, ${saySlot(next.slot, f.todayWeekday)}${where ? `, at ${where}` : ""}.${next.state === "asked" ? " They haven't answered yet." : ""}`,
        { about: them.id }, { show: "match", matchId: next.id });
    }

    case "cancel_match": {
      const them = next && player(next.opponentId);
      if (!next || !them) return reply("You have nothing booked to cancel.");
      if (f.driving) return reply("I won't cancel while you're driving. Ask me again when you're parked.");
      const hours = (next.slot * 30 - f.nowMinute) / 60;
      const cost = next.state === "asked" || hours >= 24 ? "That's free, there's plenty of notice."
        : hours >= 12 ? "It's short notice, but it won't count against you."
        : "It's under twelve hours, so it will count on your record.";
      return reply(`${them.firstName}, ${saySlot(next.slot, f.todayWeekday)}. ${cost} Say cancel it, or keep it.`,
        { pending: { kind: "cancel", matchId: next.id }, about: them.id }, { show: "match", matchId: next.id });
    }
    case "cancel_confirmed": {
      if (m.pending?.kind !== "cancel") return reply("There's nothing to cancel.");
      return reply("Cancelled, and I've let them know. Want me to find you another time?", { pending: null }, { show: "none" },
        [{ do: "cancel_match", matchId: m.pending.matchId }]);
    }

    case "running_late": {
      const them = next && player(next.opponentId);
      if (!next || !them || dayOf(next.slot) !== 0) return reply("You have no match today.");
      return reply(`I'll tell ${them.firstName} you're ${intent.minutes ? `${word(intent.minutes)} minutes` : "running"} late.`, {},
        { show: "match", matchId: next.id }, [{ do: "tell_running_late", matchId: next.id, minutes: intent.minutes }]);
    }

    case "set_availability": {
      const mask = toMask(intent.when, f.slotsNeeded);
      return reply(`Got it: ${sayWhen(intent.when, f.todayWeekday)}. Is that right?`, { pending: { kind: "availability", when: intent.when } },
        mask === EMPTY ? { show: "none" } : { show: "availability", mask });
    }

    case "report_score": {
      const them = played && player(played.opponentId);
      if (!played || !them) return reply("I don't have a finished match waiting for a score.");
      if (intent.won === null || !intent.sets) return reply(`Your match with ${them.firstName}. Did you win or lose, and what was each set?`);
      // Said winner-first or in play order; either way the sets have to agree with who won.
      const mine = orient(intent.sets, intent.won);
      if (!mine) return reply("Those sets don't match who won. Tell me once more, your score first.");
      return reply(`You ${intent.won ? "beat" : "lost to"} ${them.firstName}, ${saySets(mine)}. Right?`,
        { pending: { kind: "score", matchId: played.id, won: intent.won, sets: mine }, about: them.id },
        { show: "score", matchId: played.id, won: intent.won, sets: mine });
    }

    case "rematch": {
      const them = f.players.find((p) => p.firstName === intent.name) ?? player(played?.opponentId ?? m.about);
      if (!them) return offerNext({ when: intent.when, maxMiles: null }, []);
      const others = f.players.filter((p) => p.id !== them.id).map((p) => p.id);
      const r = offerNext({ when: intent.when, maxMiles: null }, others);
      if (r.memory.pending?.kind !== "offer") return reply(`${them.firstName} has no time that fits yours yet. I'll keep looking.`, {}, { show: "none" }, [{ do: "keep_looking", mask: null }]);
      const o = r.memory.pending.offer;
      return reply(`${them.firstName} can play ${saySlot(o.slot, f.todayWeekday)}, at ${o.court.name}. Shall I ask them?`,
        { pending: { kind: "offer", offer: o }, about: them.id, passedOn: [] }, { show: "offer", offer: o });
    }

    case "my_record": {
      const { standing, own } = f.me.commitment;
      if (own.counted === 0) return reply("No matches on your record yet. Your first one starts it.", {}, { show: "my_record" });
      const weeks = own.weeksPlayedOfLast8 >= 3 ? ` You've played ${word(own.weeksPlayedOfLast8)} of the last eight weeks.` : "";
      const kept = own.kept === own.counted ? `all ${word(own.counted)}` : `${word(own.kept)} of ${word(own.counted)}`;
      const mark = standing === "reliable" ? " You have the Reliable mark." : standing === "paused" ? " Matching is paused until we've talked." : own.counted < 5 ? ` You can earn the Reliable mark from five.` : "";
      return reply(`You've kept ${kept} matches.${mark}${weeks}`, {}, { show: "my_record" });
    }

    case "driving":
      return reply(intent.on ? "Okay, voice only. I'll save things for when you're parked. When do you want to play?" : sayWelcomeBack(f.savedCount), { pending: null }, { show: "none" }, [{ do: "driving", on: intent.on }]);

    case "invite":
      if (f.driving) return reply(PARKED, {}, { show: "none" }, [{ do: "save_for_later", what: "invite" }]);
      return reply("I'll put a message on your screen to send yourself. You pick who gets it.", {}, { show: "none" }, [{ do: "open_invite" }]);

    case "unknown": {
      const misses = memory.misses + 1;
      if (f.driving && misses > 1) return reply("Let's pick this up when you're parked.", { misses: 0, pending: null }, { show: "none" }, [{ do: "end" }]);
      if (m.pending?.kind === "offer") return { ...reply(misses > 1 ? "Say yes, no, or someone else." : "Sorry, was that a yes or a no?", { misses }), card: keep() };
      if (m.pending?.kind === "cancel") return { ...reply("Say cancel it, or keep it.", { misses }), card: keep() };
      if (m.pending) return { ...reply("Sorry, was that a yes or a no?", { misses }), card: keep() };
      return misses > 1 ? reply(HELP, { misses: 0 }, { show: "help" }) : reply("I missed that. When do you want to play?", { misses });
    }
  }
}


/** Puts the speaker's games first. Null when the sets contradict the stated result. */
function orient(sets: Array<[number, number]>, won: boolean): Array<[number, number]> | null {
  const wins = (ss: Array<[number, number]>) => ss.filter(([a, b]) => a > b).length > ss.length / 2;
  if (wins(sets) === won) return sets;
  const flipped = sets.map(([a, b]) => [b, a] as [number, number]);
  // "I lost six four, six three": people say the winner's games first.
  return !won && wins(flipped) === won ? flipped : null;
}

function sayWhen(w: When, today: number): string {
  const days = w.days ? w.days.map((d) => sayDay(d, today)) : ["any day"];
  const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0]!;
  if (w.exactStart !== undefined) return `${list} at ${sayClock(w.exactStart)}`;
  if (w.fromMinute <= 360 && w.toMinute >= 1320) return list;
  if (w.toMinute >= 1320) return `${list} after ${sayClock(w.fromMinute)}`;
  if (w.fromMinute <= 360) return `${list} before ${sayClock(w.toMinute)}`;
  return `${list}, ${sayClock(w.fromMinute)} to ${sayClock(w.toMinute)}`;
}
