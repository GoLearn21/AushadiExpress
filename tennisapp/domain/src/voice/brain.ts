/**
 * The conversation. A pure function: (memory, what was heard, facts) -> (memory, what to say, what to do).
 *
 * No clock, no network, no model. The same function runs in the phone for the prototype and can run
 * behind the API later. Five rules hold everywhere:
 *   1. It never invents. Every sentence comes from speech.ts over facts in `Facts`.
 *   2. A spoken yes may send an ask or say you'll play, once the person, day, time and court have been
 *      read out. Anything but a plain yes is asked again. The evening-before confirmation, a tap, is
 *      what makes it firm; until then either player can drop it free.
 *   3. Anything that lets another person down needs the word itself ("cancel it"), not a bare yes.
 *   4. While driving, speech only saves. Nothing reaches another player until the person is parked,
 *      except "I'm running late", which commits nobody and is worth most from a car.
 *   5. People waiting for an answer come first. Asking is easy; answers are what a network runs out of.
 */
import { DAYS, EMPTY, dayOf, minuteOf, union, window, type Mask } from "../availability.js";
import type { Commitment } from "../commitment.js";
import { rank, type Court, type Offer, type Player, type Seeker } from "../match.js";
import { DONT_KNOW, dayName, sayClock, sayDay, sayLevel, sayOffer, sayRating, saySets, saySlot, sayStanding, sayStandingShort, sayTravel, sayWelcomeBack, upper, word } from "./speech.js";
import { understand, type Expecting, type Intent, type When } from "./understand.js";

export type Match = { id: string; opponentId: string; slot: number; courtId: string; state: "incoming" | "asked" | "scheduled" | "awaiting_score" };

export type Facts = {
  /** Days since 1970, local. Slots count from today, so a conversation carried past midnight starts again. */
  today: number;
  todayWeekday: number;
  nowMinute: number;
  /** Courts without lights are playable between these. */
  lightAtMinute: number;
  darkAtMinute: number;
  maxTravelMinutes: number;
  slotsNeeded: number;
  me: Seeker & { commitment: Commitment };
  driving: boolean;
  /** Things said at the wheel that are waiting for a tap. */
  saved: Saved[];
  players: Player[];
  courts: Court[];
  matches: Match[];
  /** Someone the Matcher found while they were away. */
  suggested?: Offer;
  /** Who they may ask about by name: people they've dealt with. Left out, everyone (the demo). */
  known?: string[];
};

export type Saved =
  | { what: "ask"; playerId: string; slot: number }
  | { what: "accept"; matchId: string }
  | { what: "score"; matchId: string; won: boolean; sets: Array<[number, number]> }
  | { what: "invite" };
export const sameSaved = (a: Saved, b: Saved) => a.what === b.what &&
  (a.what === "ask" ? a.playerId === (b as typeof a).playerId : a.what === "invite" || a.matchId === (b as typeof a).matchId);

type Pending =
  | { kind: "saved"; item: Saved }
  /** `asked`: they named this person, so a new time is still about them. */
  | { kind: "offer"; offer: Offer; asked?: true }
  | { kind: "incoming"; matchId: string }
  | { kind: "cancel"; matchId: string }
  | { kind: "availability"; when: When }
  /** Asked for the score and have only part of it. */
  | { kind: "scoring"; matchId: string; won: boolean | null; sets: Array<[number, number]> | null }
  /** "Want to play them again?" / "Want me to find you another time?" */
  | { kind: "find"; playerId: string | null }
  | { kind: "block"; playerId: string; report: boolean }
  | { kind: "who_to_block"; report: boolean }
  | { kind: "score"; matchId: string; won: boolean; sets: Array<[number, number]> };

export type Memory = {
  pending: Pending | null;
  /** The last person talked about, so "are they reliable?" works after a yes. */
  about: string | null;
  asked: { when: When | null; maxMiles: number | null };
  passedOn: string[];
  lastSaid: string;
  misses: number;
  /** Asks answered or put off in this conversation, so they are not read out twice. */
  handled: string[];
  day: number | null;
};
export const FRESH: Memory = { pending: null, about: null, asked: { when: null, maxMiles: null }, passedOn: [], lastSaid: "", misses: 0, handled: [], day: null };

export type Effect =
  | { do: "ask_player"; playerId: string; slot: number; courtId: string }
  | { do: "accept_ask"; matchId: string }
  | { do: "decline_ask"; matchId: string }
  | { do: "save_for_later"; item: Saved }
  | { do: "drop_saved"; item: Saved }
  | { do: "driving"; on: boolean }
  | { do: "save_availability"; mask: Mask }
  /** Private: the other player is never told. A report also goes to a person at Rally. */
  | { do: "block"; playerId: string; report: boolean }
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
  | { show: "availability"; mask: Mask; says: string }
  | { show: "score"; matchId: string; won: boolean; sets: Array<[number, number]> }
  | { show: "saved"; item: Saved }
  | { show: "my_record" }
  | { show: "help" }
  | { show: "none" };

export type Reply = { memory: Memory; say: string; /** The words to show beside a card that already carries the facts. */ brief: string; card: Card; effects: Effect[]; heardAs: Intent["kind"] };

export const HELLO = "Hi. When do you want to play?";
export const HELP = "Try: find me a match Saturday morning. Or: what's my next match. Or: I'm free Tuesday after six.";

export type Greeting = Pick<Reply, "memory" | "say" | "brief" | "card">;
const WELCOME = "I'm Rally, an automated voice. I find you tennis partners nearby. When do you want to play?";
/** What the app says when it opens: first anyone waiting on you, then the open question. */
export function greet(f: Facts, handled: string[] = [], first = false): Greeting {
  const base = { ...FRESH, handled, day: f.today };
  // Someone new hears what this is, and that it is a machine, before anything else.
  if (first) return { memory: { ...base, lastSaid: WELCOME }, say: WELCOME, brief: "I find you tennis partners nearby. When do you want to play?", card: { show: "none" } };
  const waiting = incomingAsk(f, handled);
  if (!waiting && f.suggested && f.me.commitment.standing !== "paused") {
    const offer = f.suggested, say = `Hi. ${sayOffer(offer, f.todayWeekday)}`;
    return { memory: { ...base, pending: { kind: "offer", offer }, about: offer.player.id, lastSaid: say }, say, brief: `Found you a match. Shall I ask ${offer.player.firstName}?`, card: { show: "offer", offer } };
  }
  if (!waiting) return { memory: { ...base, lastSaid: HELLO }, say: HELLO, brief: HELLO, card: { show: "none" } };
  const say = `Hi. ${waiting.say}`;
  return { memory: { ...base, pending: { kind: "incoming", matchId: waiting.match.id }, about: waiting.match.opponentId, lastSaid: say }, say, brief: waiting.brief, card: { show: "match", matchId: waiting.match.id } };
}

function incomingAsk(f: Facts, handled: string[]): { match: Match; say: string; brief: string } | null {
  const them = (x: Match) => f.players.find((p) => p.id === x.opponentId);
  const match = f.matches.filter((x) => x.state === "incoming" && x.slot * 30 > f.nowMinute && !handled.includes(x.id) && them(x) && !them(x)!.blocked)
    .sort((a, b) => a.slot - b.slot)[0];
  const at = match && f.courts.find((c) => c.id === match.courtId);
  if (!match || !at) return null;
  const { firstName, commitment } = them(match)!;
  return { match, say: `${firstName} wants to play ${saySlot(match.slot, f.todayWeekday)}, ${at.name}. ${upper(sayStandingShort(commitment))}. Can you make it?`, brief: `${firstName} wants to play. Can you make it?` };
}

export function expecting(m: Memory): Expecting {
  const k = m.pending?.kind;
  return k === undefined ? "anything" : k === "cancel" ? "cancel_confirmation" : k === "who_to_block" ? "a_name" : "yes_or_no";
}

/** A spoken "when" as slots. "At nine" asks for exactly nine; "morning" asks for the whole morning. */
export function toMask(when: When, slotsNeeded: number): Mask {
  const once = when.days ?? Array.from({ length: 14 }, (_, d) => d);
  const days = when.weekly ? [...new Set(once.flatMap((d) => [d, d + 7, d + 14]))] : once;
  const [from, to] = when.exactStart !== undefined
    ? [when.exactStart, when.exactStart + slotsNeeded * 30]
    : [when.fromMinute, when.toMinute];
  return union([...days.filter((d) => d < DAYS).map((d) => window(d, from, to)), ...(when.also ?? []).map((w) => toMask(w, slotsNeeded))]);
}

/** A correction to times just read back: "and Thursday too" adds, "only until eight" narrows, "no, Wednesday" replaces. */
function changed(was: When, now: When, heard: string): When {
  if (/\b(too|also|as well|add|and)\b/i.test(heard) && now.days) return { ...was, also: [...(was.also ?? []), { ...now, ...(now.fromMinute === 360 && now.toMinute === 1320 && now.exactStart === undefined && { fromMinute: was.fromMinute, toMinute: was.toMinute }) }] };
  if (now.days || now.except) return now;
  const pm = (x: number) => (was.fromMinute >= 720 && x < 720 && x > 360 ? x + 720 : x);
  return { ...now, ...(was.days && { days: was.days }), ...(was.weekly && { weekly: true as const }),
    fromMinute: now.fromMinute === 360 ? was.fromMinute : pm(now.fromMinute), toMinute: now.toMinute === 1320 ? was.toMinute : pm(now.toMinute) };
}

export function respond(before: Memory, heard: string, f: Facts): Reply {
  // Yesterday's "Saturday" is not today's. Nothing said before midnight can be agreed to after it.
  const memory: Memory = before.day !== null && before.day !== f.today ? { ...FRESH, day: f.today } : { ...before, day: f.today };
  // Saying a first name must not reveal who else lives nearby.
  const known = f.known ? f.players.filter((p) => f.known!.includes(p.id) || p.id === memory.about || memory.passedOn.includes(p.id)) : f.players;
  const names = known.map((p) => p.firstName);
  const named = (id: string | undefined) => f.players.find((p) => p.id === id)?.firstName ?? null;
  const p0 = memory.pending;
  const matched = p0 && "matchId" in p0 ? f.matches.find((x) => x.id === p0.matchId) : undefined;
  const table = p0 === null ? undefined
    : p0.kind === "offer" ? { kind: p0.kind, name: p0.offer.player.firstName, slot: p0.offer.slot }
    : { kind: p0.kind, name: named("playerId" in p0 ? p0.playerId ?? undefined : matched?.opponentId), slot: p0.kind === "incoming" ? matched?.slot ?? null : null };
  const intent = understand(heard, { todayWeekday: f.todayWeekday, nowMinute: f.nowMinute, expecting: expecting(memory), names, ...(table && { table }) });
  const m: Memory = { ...memory, misses: 0 };
  const player = (id: string | null) => f.players.find((p) => p.id === id) ?? null;
  const court = (id: string) => f.courts.find((c) => c.id === id) ?? null;

  const reply = (say: string, over: Partial<Memory> = {}, card: Card = { show: "none" }, effects: Effect[] = [], brief = say): Reply => ({
    memory: { ...m, ...over, lastSaid: say }, say, brief, card, effects, heardAs: intent.kind,
  });

  const upcoming = f.matches.filter((x) => (x.state === "asked" || x.state === "scheduled") && (x.slot + f.slotsNeeded) * 30 > f.nowMinute);
  const next = [...upcoming].sort((a, b) => a.slot - b.slot)[0] ?? null;
  const played = f.matches.find((x) => x.state === "awaiting_score") ?? null;

  const best = (players: Player[], mask: Mask | null, travel: number, near?: number): Offer | null => {
    const busy = union(upcoming.map((x) =>
      window(dayOf(x.slot), minuteOf(x.slot) - 60, minuteOf(x.slot) + f.slotsNeeded * 30 + 60)));
    return rank({ ...f.me, free: f.me.free & ~busy, preferred: f.me.preferred & ~busy }, players, new Map(f.courts.map((c) => [c.id, c])), {
      asked: mask === null ? null : mask & ~busy, maxTravelMinutes: travel, slotsNeeded: f.slotsNeeded,
      lightAtMinute: f.lightAtMinute, darkAtMinute: f.darkAtMinute, nowMinute: f.nowMinute, ...(near !== undefined && { near }),
    })[0] ?? null;
  };
  /** The world moves while people talk, so a yes is checked again before anything is sent. */
  const stillOn = (playerId: string, slot: number): Offer | null => {
    const them = player(playerId);
    if (!them || f.me.commitment.standing === "paused" || f.matches.some((x) => x.opponentId === playerId && x.state === "asked")) return null;
    const minute = minuteOf(slot);
    return best([them], window(dayOf(slot), minute, minute + f.slotsNeeded * 30), f.maxTravelMinutes);
  };
  const stillAsked = (matchId: string) => {
    const x = f.matches.find((y) => y.id === matchId);
    return x && x.state === "incoming" && x.slot * 30 > f.nowMinute && !player(x.opponentId)?.blocked ? x : null;
  };

  /** Things said at the wheel come back one at a time, each as a plain yes or no. */
  const nextSaved = (lead: string, left: Saved[], effects: Effect[], after: () => Reply): Reply => {
    const item = left[0];
    if (!item) { const r = after(); return { ...r, effects: [...effects, ...r.effects] }; }
    const x = "matchId" in item ? f.matches.find((y) => y.id === item.matchId) : undefined;
    const n = named(item.what === "ask" ? item.playerId : x?.opponentId) ?? "them";
    const q = item.what === "ask" ? `Ask ${n}, ${saySlot(item.slot, f.todayWeekday)}?`
      : item.what === "accept" ? `Say yes to ${n}${x ? `, ${saySlot(x.slot, f.todayWeekday)}` : ""}?`
      : item.what === "score" ? `Send your score against ${n}, ${saySets(item.sets)}?` : "Invite a friend?";
    return reply(`${lead}${q}`, { pending: { kind: "saved", item } }, { show: "saved", item }, effects);
  };

  const offerNext = (asked: Memory["asked"], passedOn: string[], lead = ""): Reply => {
    if (f.me.commitment.standing === "paused") return reply("Your matching is paused until we've talked. We'll be in touch.", { pending: null });
    const already = new Set([...passedOn, ...f.matches.filter((x) => x.state === "asked" || x.state === "incoming").map((x) => x.opponentId),
      ...f.saved.flatMap((x) => (x.what === "ask" ? [x.playerId] : []))]);
    const travel = asked.maxMiles !== null ? Math.min(f.maxTravelMinutes, asked.maxMiles * 3) : f.maxTravelMinutes;
    const near = asked.when?.exactStart ?? (asked.when && asked.when.fromMinute > 360 ? asked.when.fromMinute : undefined);
    const find = (mask: Mask | null) => best(f.players.filter((p) => !already.has(p.id)), mask, travel, near);

    const wanted = asked.when ? toMask(asked.when, f.slotsNeeded) : null;
    // "Saturday morning" first means the part of it they are usually free, if anyone fits there.
    let offer = (wanted === null ? null : find(wanted & f.me.free)) ?? find(wanted);
    let opening = lead;
    if (!offer && asked.when) {
      // Say plainly that the request didn't fit, then give the closest real option.
      const sameDays = asked.when.days ? find(toMask({ days: [asked.when, ...(asked.when.also ?? [])].flatMap((w) => w.days ?? []), fromMinute: 360, toMinute: 1320 }, f.slotsNeeded)) : null;
      offer = sameDays ?? find(null);
      if (offer) opening = `${lead}Nobody${passedOn.length ? " else" : ""} fits that time. Closest I have: `;
    }
    if (!offer) {
      return reply(
        `${passedOn.length ? "That's everyone who fits right now" : "Nobody near you fits yet"}. I'll keep looking and tell you when someone does. Know someone who'd play? Say invite a friend.`,
        { pending: null, asked, passedOn }, { show: "none" }, [{ do: "keep_looking", mask: wanted }]);
    }
    return reply(opening + sayOffer(offer, f.todayWeekday), { pending: { kind: "offer", offer }, about: offer.player.id, asked, passedOn }, { show: "offer", offer }, [],
      `${opening.replace(/ Closest I have: $/, " This is the closest. ")}Shall I ask ${offer.player.firstName}?`);
  };

  const withPlayer = (id: string, when: When | null): Reply => {
    const them = player(id)!;
    const others = f.players.filter((p) => p.id !== id).map((p) => p.id);
    const r = offerNext({ when, maxMiles: null }, others);
    // One sentence for every reason (full diary, blocked, paused), so none is given away.
    if (r.memory.pending?.kind !== "offer") return reply(`I don't have a time with ${them.firstName} right now. Say someone else, or another day.`, { pending: null, about: null });
    const o = r.memory.pending.offer;
    return reply(`${them.firstName} can play ${saySlot(o.slot, f.todayWeekday)}, at ${o.court.name}. Shall I ask them?`,
      { pending: { kind: "offer", offer: o, asked: true }, about: id, passedOn: [] }, { show: "offer", offer: o });
  };
  const confirmTimes = (when: When): Reply => {
    const mask = toMask(when, f.slotsNeeded);
    return reply(`Got it: ${sayWhen(when, f.todayWeekday)}. Is that right?`, { pending: { kind: "availability", when } },
      mask === EMPTY ? { show: "none" } : { show: "availability", mask, says: sayWhen(when, f.todayWeekday) }, [], "Is that right?");
  };

  const keep = (): Card =>
    m.pending?.kind === "score" ? { show: "score", matchId: m.pending.matchId, won: m.pending.won, sets: m.pending.sets } :
    m.pending?.kind === "saved" ? { show: "saved", item: m.pending.item } :
    m.pending?.kind === "availability" ? { show: "availability", mask: toMask(m.pending.when, f.slotsNeeded), says: sayWhen(m.pending.when, f.todayWeekday) } :
    m.pending?.kind === "offer" ? { show: "offer", offer: m.pending.offer }
    : m.pending && "matchId" in m.pending ? { show: "match", matchId: m.pending.matchId }
    : { show: "none" };
  const PARKED = "Saved. I'll have it ready when you're parked.";
  /** After answering one ask, go straight to the next person waiting. */
  const thenWaiting = (say: string, answeredId: string, effects: Effect[], short = say): Reply => {
    const handled = [...m.handled, answeredId];
    const more = incomingAsk(f, handled);
    return more
      ? reply(`${say} ${more.say}`, { pending: { kind: "incoming", matchId: more.match.id }, about: more.match.opponentId, handled }, { show: "match", matchId: more.match.id }, effects, `${short} ${more.brief}`)
      : reply(say, { pending: null, handled }, f.driving ? { show: "none" } : { show: "match", matchId: answeredId }, effects, short);
  };

  switch (intent.kind) {
    case "start_over": return { ...greet(f, m.handled), effects: [], heardAs: intent.kind };
    case "stop": return reply("Okay. Tap when you want me.", { pending: null }, { show: "none" }, [{ do: "end" }]);
    case "repeat": return { ...reply(m.lastSaid || HELLO), card: keep() };
    case "help": return reply(HELP, {}, { show: "help" });

    case "find": {
      // "Yes, but Sunday" keeps the distance limit; a fresh request replaces everything.
      const revising = m.pending?.kind === "offer";
      return offerNext({ when: intent.when, maxMiles: intent.maxMiles ?? (revising ? m.asked.maxMiles : null) }, revising ? m.passedOn : []);
    }

    case "other_time": {
      if (m.pending?.kind === "incoming") {
        const x = f.matches.find((y) => y.id === (m.pending as { matchId: string }).matchId);
        return { ...reply(`${table?.name ?? "They"} asked for ${x ? saySlot(x.slot, f.todayWeekday) : "that time"}, and I can't move it yet. Can you make that?`), card: keep() };
      }
      if (m.pending?.kind === "availability") return confirmTimes(changed(m.pending.when, intent.when, heard));
      if (m.pending?.kind === "find" && m.pending.playerId) return withPlayer(m.pending.playerId, intent.when);
      // "Yes, but after nine" is still about the same day.
      const day = m.pending?.kind === "offer" && !intent.when.days ? [dayOf(m.pending.offer.slot)] : intent.when.days;
      const at = m.pending?.kind === "offer" ? minuteOf(m.pending.offer.slot) : 0;
      const when = { ...intent.when, days: day };
      // "Can we do seven?" about a six o'clock match in the evening means seven in the evening.
      if (when.exactStart !== undefined && at >= 720 && when.exactStart < 720 && !/\b(am|a\.m\.?|morning)\b/i.test(heard)) when.exactStart += 720;
      if (m.pending?.kind === "offer" && m.pending.asked) return withPlayer(m.pending.offer.player.id, when);
      return offerNext({ when, maxMiles: m.asked.maxMiles }, m.passedOn);
    }
    case "another_time": return m.pending?.kind === "incoming"
      ? { ...reply(`I can't move ${table?.name ?? "their"}'s time yet. Can you make it?`), card: keep() }
      : reply("When suits you?", { pending: null });
    case "wait": return { ...reply("Take your time."), card: keep() };
    case "not_offered": if (intent.what === "move") return { ...reply("I can't move a match yet. I can cancel it and find you another time."), card: keep() };
      return { ...reply(intent.what === "doubles" ? "I only set up singles for now. When do you want to play?" : "I can't choose by that yet. You see who it is before I ask anyone."), card: keep() };

    case "never_mind":
      return reply(m.pending?.kind === "incoming" ? "Okay, I'll leave it for now." : m.pending?.kind === "cancel" ? "Okay. Your match is still on." : "Okay. Nothing sent.", { pending: null });
    case "a_date": return { ...reply("Which day of the week is that?"), card: keep() };
    case "what_others_see": return { ...reply("Others see your first name, level, court, matches played, and the Reliable mark once you've earned it. Only you see misses."), card: keep() };
    case "late_another_day": return reply("Tell me on the day and I'll pass it on.");
    case "are_you_real": return { ...reply("I'm an automated voice, not a person. The players are real people."), card: keep() };
    case "thanks": return { ...reply("You're welcome."), card: keep() };

    case "block":
    case "named": {
      const wants = intent.kind === "block" ? intent.report : m.pending?.kind === "who_to_block" && m.pending.report;
      const who = known.find((p) => p.firstName === intent.name) ?? (intent.kind === "block" ? player(m.about) : null);
      if (!who) return reply("I'm listening. Who do you mean? Say their first name.", { pending: { kind: "who_to_block", report: wants } });
      return reply(`${wants ? "I'm sorry that happened. " : ""}Stop matching you with ${who.firstName}${wants ? " and send this to a person at Rally" : ""}? They won't be told.`,
        { pending: { kind: "block", playerId: who.id, report: wants }, about: who.id });
    }

    case "another": {
      if (m.pending?.kind !== "offer") return offerNext(m.asked, m.passedOn);
      return offerNext(m.asked, [...m.passedOn, m.pending.offer.player.id]);
    }

    case "yes": {
      const p = m.pending;
      if (!p) return reply(HELLO);
      if (p.kind === "saved") {
        const { item } = p;
        const did: Effect[] = [{ do: "drop_saved", item }];
        let say = "";
        if (item.what === "ask") {
          const o = stillOn(item.playerId, item.slot);
          if (o) { did.push({ do: "ask_player", playerId: item.playerId, slot: item.slot, courtId: o.court.id }); say = `Asked ${o.player.firstName}. `; }
          else say = "That time has gone. ";
        } else if (item.what === "accept") {
          const x = stillAsked(item.matchId);
          if (x) { did.push({ do: "accept_ask", matchId: x.id }); say = `You're on with ${named(x.opponentId)}. `; } else say = "That ask has gone. ";
        } else if (item.what === "score") { did.push({ do: "submit_score", matchId: item.matchId, won: item.won, sets: item.sets }); say = "Score sent. "; }
        else { did.push({ do: "open_invite" }); say = "The message is on your screen. "; }
        return nextSaved(say, f.saved.filter((x) => !sameSaved(x, item)), did, () => reply(`${say}That's everything.`, { pending: null }));
      }
      if (p.kind === "offer") {
        const { player: them, slot } = p.offer;
        if (f.driving) return reply(PARKED, { pending: null, about: them.id }, { show: "none" }, [{ do: "save_for_later", item: { what: "ask", playerId: them.id, slot } }]);
        const now = stillOn(them.id, slot);
        if (!now) return offerNext(m.asked, [...m.passedOn, them.id], "That time has just gone. ");
        return reply(
          `Asked. ${them.firstName}, ${saySlot(slot, f.todayWeekday)}. I'll tell you when they answer. You both confirm the evening before.`,
          { pending: null, about: them.id, passedOn: [] },
          { show: "asked", playerId: them.id, slot, courtId: now.court.id },
          [{ do: "ask_player", playerId: them.id, slot, courtId: now.court.id }],
          `Asked. I'll tell you when ${them.firstName} answers.`);
      }
      if (p.kind === "find") return p.playerId ? withPlayer(p.playerId, null) : offerNext({ when: null, maxMiles: null }, []);
      if (p.kind === "scoring") return reply("Did you win or lose, and what was each set?");
      if (p.kind === "block") {
        const who = player(p.playerId)!;
        const did: Effect[] = [{ do: "block", playerId: who.id, report: p.report }];
        const done = `Done. I won't match you with ${who.firstName} again.${p.report ? " Someone will read your report." : ""}`;
        const still = upcoming.find((x) => x.opponentId === who.id);
        if (!still) return reply(done, { pending: null, about: null }, { show: "none" }, did);
        const left = `You still have a match with them, ${saySlot(still.slot, f.todayWeekday)}.`;
        return f.driving
          ? reply(`${done} ${left} You don't have to go. Ask me to cancel it when you're parked.`, { pending: null }, { show: "none" }, did)
          : reply(`${done} ${left} Say cancel it, or keep it.`, { pending: { kind: "cancel", matchId: still.id } }, { show: "match", matchId: still.id }, did);
      }
      if (p.kind === "incoming") {
        const wanted = stillAsked(p.matchId);
        if (!wanted) return thenWaiting("That ask has gone.", p.matchId, []);
        if (f.me.commitment.standing === "paused") return reply("Your matching is paused until we've talked. We'll be in touch.", { pending: null });
        const clash = f.matches.find((x) => x.state === "scheduled" && Math.abs(x.slot - wanted.slot) < f.slotsNeeded);
        if (clash) return reply(`You already play ${named(clash.opponentId) ?? "someone"} then, ${saySlot(clash.slot, f.todayWeekday)}. I haven't answered this one.`, { pending: null, handled: [...m.handled, p.matchId] }, { show: "match", matchId: clash.id });
        if (f.driving) return thenWaiting(PARKED, p.matchId, [{ do: "save_for_later", item: { what: "accept", matchId: p.matchId } }]);
        return thenWaiting(`You're on with ${named(wanted.opponentId) ?? "them"}. You both confirm the evening before.`, p.matchId, [{ do: "accept_ask", matchId: p.matchId }], "See you out there.");
      }
      if (p.kind === "availability") {
        const mask = toMask(p.when, f.slotsNeeded);
        return reply("Saved. I'll look for matches then.", { pending: null }, { show: "availability", mask, says: sayWhen(p.when, f.todayWeekday) }, [{ do: "save_availability", mask }]);
      }
      if (p.kind === "score") {
        if (f.driving) return reply(PARKED, { pending: null }, { show: "none" }, [{ do: "save_for_later", item: { what: "score", matchId: p.matchId, won: p.won, sets: p.sets } }]);
        return reply("Sent. It counts once your opponent agrees. Want to play them again?", { pending: { kind: "find", playerId: matched?.opponentId ?? null } },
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
      if (p?.kind === "saved") return nextSaved("Okay, dropped. ", f.saved.filter((x) => !sameSaved(x, p.item)), [{ do: "drop_saved", item: p.item }], () => reply("Okay, dropped. That's everything.", { pending: null }));
      if (p?.kind === "block") return reply("Okay, nothing changed.", { pending: null });
      if (p?.kind === "score") return reply("No problem. Tell me the score again, set by set.", { pending: null });
      if (p?.kind === "find" || p?.kind === "scoring") return reply("Okay.", { pending: null });
      if (p?.kind === "availability") return reply("Okay, not saved. When are you free?", { pending: null });
      return reply("Okay.");
    }

    case "ask": {
      const who = known.find((x) => x.firstName === intent.name) ?? player(m.about);
      if (!who) return reply(DONT_KNOW + " Ask me to find you a match first.");
      const n = who.firstName;
      if (intent.about === "private") return { ...reply(`I don't share that. You'll see ${n}'s name, level and court.`), card: keep() };
      const nudge = table?.name && table.name !== n && (m.pending?.kind === "offer" || m.pending?.kind === "incoming") ? ` Back to ${table.name}: yes or no?` : m.pending?.kind === "offer" ? " Shall I ask them?" : m.pending?.kind === "incoming" ? " Can you make it?" : "";
      const at = court(who.courtId);
      if (intent.about === "commitment") {
        // Same answer whatever the reason someone has no mark: nobody's misses are ever shared.
        const rest = who.commitment.standing === "reliable" ? "" : " That's all I share about anyone. You'll both confirm the evening before.";
        return reply(`${sayStanding(n, who.commitment)}.${rest}${nudge}`, {}, keep());
      }
      if (intent.about === "level") return reply(`${sayRating(n, who.rating)}. That's ${sayLevel(who.rating.mu - f.me.rating.mu)}.${nudge}`, {}, keep());
      if (intent.about === "distance") return reply(at ? `${at.name}, ${sayTravel(who.travelMinutes)}.${nudge}` : DONT_KNOW, {}, keep());
      if (intent.about === "when") {
        const slot = m.pending?.kind === "offer" ? m.pending.offer.slot : m.pending?.kind === "incoming" && matched ? matched.slot : next?.opponentId === who.id ? next.slot : null;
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
      const byDay = intent.when?.days ?? intent.when?.except;
      const next = [...upcoming].sort((a, b) => a.slot - b.slot).find((x) =>
        intent.name ? named(x.opponentId) === intent.name : byDay ? byDay.includes(dayOf(x.slot)) : true) ?? null;
      const them = next && player(next.opponentId);
      if (!next || !them) return byDay && !upcoming.length ? offerNext({ when: intent.when, maxMiles: null }, []) : reply(upcoming.length ? "I can't find that match. Ask me what's next to hear what you have." : "You have nothing booked to cancel.");
      if (f.driving) return reply("I won't cancel while you're driving. Ask me again when you're parked.");
      const hours = (next.slot * 30 - f.nowMinute) / 60;
      const cost = next.state === "asked" || hours >= 24 ? "That's free, there's plenty of notice."
        : hours >= 12 ? "It's short notice, but it won't count against you."
        : "It's under twelve hours, so it counts on your record unless it's rain or an injury.";
      return reply(`${them.firstName}, ${saySlot(next.slot, f.todayWeekday)}. ${cost} Say cancel it, or keep it.`,
        { pending: { kind: "cancel", matchId: next.id }, about: them.id }, { show: "match", matchId: next.id });
    }
    case "cancel_confirmed": {
      if (m.pending?.kind !== "cancel") return reply("There's nothing to cancel.");
      return reply("Cancelled, and I've let them know. Want me to find you another time?", { pending: { kind: "find", playerId: null } }, { show: "none" },
        [{ do: "cancel_match", matchId: m.pending.matchId }]);
    }

    case "running_late": {
      const next = upcoming.filter((x) => x.state === "scheduled").sort((a, b) => a.slot - b.slot)[0];
      const them = next && player(next.opponentId);
      if (!next || !them || dayOf(next.slot) !== 0) return reply("You have no match today.");
      return reply(`I'll tell ${them.firstName} you're ${intent.minutes ? `${word(intent.minutes)} minutes` : "running"} late.`, {},
        { show: "match", matchId: next.id }, [{ do: "tell_running_late", matchId: next.id, minutes: intent.minutes }]);
    }

    case "set_availability": return confirmTimes(intent.when);

    case "report_score": {
      const them = played && player(played.opponentId);
      if (!played || !them) return reply("I don't have a finished match waiting for a score.");
      const part = m.pending?.kind === "score" || m.pending?.kind === "scoring" ? m.pending : null;
      const won = intent.won ?? part?.won ?? null, sets = intent.sets ?? part?.sets ?? null;
      if (won === null || !sets) {
        const ask = sets ? "Did you win or lose?" : won === null ? "Did you win or lose, and what was each set?" : "What was each set?";
        return reply(`${part ? "" : `Your match with ${them.firstName}. `}${ask}`, { pending: { kind: "scoring", matchId: played.id, won, sets }, about: them.id });
      }
      // Said winner-first or in play order; either way the sets have to agree with who won.
      const mine = orient(sets, won);
      if (!mine) return reply("Those sets don't match who won. Tell me once more, your score first.", { pending: null });
      return reply(`You ${won ? "beat" : "lost to"} ${them.firstName}, ${saySets(mine)}. Right?`,
        { pending: { kind: "score", matchId: played.id, won, sets: mine }, about: them.id },
        { show: "score", matchId: played.id, won, sets: mine });
    }

    case "rematch": {
      const id = known.find((p) => p.firstName === intent.name)?.id ?? played?.opponentId ?? m.about;
      return id && player(id) ? withPlayer(id, intent.when) : offerNext({ when: intent.when, maxMiles: null }, []);
    }

    case "my_record": {
      const { standing, own } = f.me.commitment;
      if (own.counted === 0) return reply("No matches on your record yet. Your first one starts it.", {}, { show: "my_record" });
      const weeks = own.weeksPlayedOfLast8 >= 3 ? ` You've played ${word(own.weeksPlayedOfLast8)} of the last eight weeks.` : "";
      const kept = own.kept === own.counted ? `all ${word(own.counted)}` : `${word(own.kept)} of ${word(own.counted)}`;
      const mark = standing === "reliable" ? " You have the Reliable mark." : standing === "paused" ? " Matching is paused until we've talked." : own.counted < 5 ? ` You can earn the Reliable mark from five.` : "";
      return reply(`You've kept ${kept} matches.${mark}${weeks}`, {}, { show: "my_record" });
    }

    case "driving": {
      const did: Effect[] = [{ do: "driving", on: intent.on }];
      if (intent.on && intent.when) { const r = offerNext({ when: intent.when, maxMiles: null }, [], "Okay, voice only. "); return { ...r, effects: [...did, ...r.effects] }; }
      if (intent.on) return reply("Okay, voice only. I'll save things for when you're parked. When do you want to play?", { pending: null, handled: m.handled }, { show: "none" }, did);
      return nextSaved(`${sayWelcomeBack(f.saved.length)} `, f.saved, did, () => reply("Welcome back.", { pending: null, handled: [] }));
    }

    case "whats_saved":
      if (f.driving) return { ...reply(f.saved.length ? "I'm keeping it for when you're parked." : "Nothing saved yet."), card: keep() };
      return nextSaved("", f.saved, [], () => reply("Nothing saved."));

    case "invite":
      if (f.driving) return reply(PARKED, {}, { show: "none" }, [{ do: "save_for_later", item: { what: "invite" } }]);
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
  if (w.also) return [w, ...w.also].map((x) => { const { also: _, ...one } = x; return sayWhen(one, today); }).join(", and ");
  const days = w.except ? [`any day except ${w.except.map((d) => sayDay(d, today)).join(" and ")}`] : w.days ? w.weekly ? [...new Set(w.days.map((d) => `every ${dayName((today + d) % 7)}`))] : w.days.map((d) => sayDay(d, today)) : ["any day"];
  const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0]!;
  if (w.exactStart !== undefined) return `${list} at ${sayClock(w.exactStart)}`;
  if (w.fromMinute <= 360 && w.toMinute >= 1320) return list;
  if (w.toMinute >= 1320) return `${list} after ${sayClock(w.fromMinute)}`;
  if (w.fromMinute <= 360) return `${list} before ${sayClock(w.toMinute)}`;
  return `${list}, ${sayClock(w.fromMinute)} to ${sayClock(w.toMinute)}`;
}
