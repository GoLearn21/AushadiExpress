/** Everything the app may say, built from server-computed facts. If it isn't here, it isn't said. */
import { dayOf, minuteOf } from "../availability.js";
import type { Commitment } from "../commitment.js";
import type { Offer, Rating } from "../match.js";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const dayName = (weekday: number) => DAY_NAMES[weekday]!;
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
export const word = (n: number) => WORDS[n] ?? String(n);

export function sayClock(minute: number): string {
  const h = Math.floor(minute / 60), m = minute % 60;
  if (minute === 720) return "noon";
  const hour = word(h % 12 === 0 ? 12 : h % 12);
  const half = m === 0 ? "" : m === 30 ? " thirty" : ` ${m}`;
  return `${hour}${half} ${h < 12 ? "in the morning" : h < 17 ? "in the afternoon" : "in the evening"}`;
}

export function sayDay(day: number, todayWeekday: number): string {
  if (day === 0) return "today";
  if (day === 1) return "tomorrow";
  const name = DAY_NAMES[(todayWeekday + day) % 7]!;
  return day < 7 ? name : day < 14 ? `${name} next week` : `${name} in two weeks`;
}

export const saySlot = (slot: number, todayWeekday: number) =>
  `${sayDay(dayOf(slot), todayWeekday)} at ${sayClock(minuteOf(slot))}`;

export function sayLevel(gap: number): string {
  if (gap > 0.35) return "a step up from you";
  if (gap < -0.35) return "a little below your level";
  return "right around your level";
}

/** Declared levels are the player's own word; only confirmed results make it ours. */
export function sayRating(name: string, r: Rating): string {
  const level = (Math.round(r.mu * 10) / 10).toFixed(1);
  return r.matchesCounted < 3
    ? `${name} says they play at about ${level}. No confirmed results yet`
    : `${name} plays at about ${level}, from ${r.matchesCounted} confirmed results`;
}

/**
 * What may be said about someone else: the mark if they earned it, and matches played. Never a
 * miss, a rate, a reason or a character word, whatever is asked (research/26 §5).
 */
export function sayStanding(name: string, c: Commitment): string {
  const n = c.played;
  if (c.standing === "reliable") return `${name} has our Reliable mark, with ${word(n)} matches played on Rally`;
  if (n === 0) return `${name} is new to Rally`;
  return `${name} has played ${word(n)} ${n === 1 ? "match" : "matches"} on Rally`;
}
export const standingLabel = (c: Commitment) =>
  c.standing === "reliable" ? "Reliable" : c.played === 0 ? "New to Rally" : `${c.played} ${c.played === 1 ? "match" : "matches"} on Rally`;

export const sayTravel = (minutes: number) => `about ${word(Math.max(5, Math.round(minutes / 5) * 5))} minutes away`;

/** The same facts in a few words, for when the name has just been said. */
export const sayStandingShort = (c: Commitment) =>
  c.played === 0 ? "New to Rally" : `${c.standing === "reliable" ? "Reliable, " : ""}${word(c.played)} ${c.played === 1 ? "match" : "matches"}${c.standing === "reliable" ? "" : " on Rally so far"}`;

/** Heard, not read: one breath per fact, and the question last. */
export const sayOffer = (o: Offer, todayWeekday: number) =>
  `${o.player.firstName}, ${sayLevel(o.levelGap)}, ${sayTravel(o.player.travelMinutes)}. ` +
  `${upper(sayStandingShort(o.player.commitment))}. ` +
  `${upper(saySlot(o.slot, todayWeekday))}, ${o.court.name}. Shall I ask?`;

export const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export const saySets = (sets: Array<[number, number]>) => sets.map(([a, b]) => `${word(a)} ${b === 0 ? "love" : word(b)}`).join(", ");

export const sayWelcomeBack = (saved: number) =>
  saved === 0 ? "Welcome back." : `Welcome back. ${saved === 1 ? "One thing is" : `${upper(word(saved))} things are`} saved for you to check.`;

export const DONT_KNOW = "I don't have that.";
