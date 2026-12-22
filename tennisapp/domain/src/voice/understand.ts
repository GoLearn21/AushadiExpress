/**
 * Turns what the speech model heard into a small, closed set of intents.
 *
 * Deterministic on purpose: it costs nothing, runs on the phone, answers instantly, and can be
 * tested. What it cannot place comes back as `unknown`, and the app asks again instead of guessing.
 */

/** A spoken time preference. Days count forward from today; minutes are local, after midnight. */
export type When = { days: number[] | null; fromMinute: number; toMinute: number; exactStart?: number };

export type Intent =
  | { kind: "find"; when: When | null; maxMiles: number | null }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "another" }
  | { kind: "ask"; about: "commitment" | "level" | "distance" | "when" | "who" }
  | { kind: "next_match" }
  | { kind: "cancel_match" }
  | { kind: "cancel_confirmed" }
  | { kind: "running_late"; minutes: number | null }
  | { kind: "set_availability"; when: When }
  | { kind: "report_score"; won: boolean | null; sets: Array<[number, number]> | null }
  | { kind: "rematch"; name: string | null; when: When | null }
  | { kind: "my_record" }
  | { kind: "invite" }
  | { kind: "repeat" }
  | { kind: "driving"; on: boolean }
  | { kind: "help" }
  | { kind: "stop" }
  | { kind: "start_over" }
  | { kind: "unknown"; heard: string };

export type Expecting = "anything" | "yes_or_no" | "cancel_confirmation" | "a_time";

export type ListenContext = {
  /** 0 = Sunday. */
  todayWeekday: number;
  nowMinute: number;
  expecting: Expecting;
  /** First names that make sense right now, so a near miss can still land. */
  names: string[];
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const NUMBERS: Record<string, number> = {
  zero: 0, love: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20,
  thirty: 30, forty: 40, half: 30,
};
/** Homophones speech models return for scores and times. Applied only where a number is expected. */
const SOUNDS_LIKE: Record<string, string> = { won: "one", to: "two", too: "two", for: "four", ate: "eight", sicks: "six", sex: "six" };

const DAY_END = 22 * 60;
const PARTS: Record<string, [number, number]> = {
  morning: [6 * 60, 12 * 60],
  afternoon: [12 * 60, 17 * 60],
  evening: [17 * 60, DAY_END],
  tonight: [17 * 60, DAY_END],
  night: [17 * 60, DAY_END],
  lunch: [11 * 60 + 30, 14 * 60],
  lunchtime: [11 * 60 + 30, 14 * 60],
};

export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/to-(morrow|night|day)\b/g, "to$1")
    .replace(/[’‘]/g, "'")
    .replace(/(\d)\s*[-–]\s*(\d)/g, "$1 $2")
    .replace(/\b(\d{1,2})(am|pm)\b/g, "$1 $2")
    .replace(/\b([ap])\.\s?m\.?/g, "$1m")
    .replace(/[^a-z0-9:' ]+/g, " ")
    .replace(/\bsome one\b/g, "someone")
    .replace(/\s+/g, " ")
    .trim();
}

export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

function weekdayOf(token: string): number {
  const word = token.replace(/'?s$/, "");
  for (let i = 0; i < 7; i++) {
    const day = WEEKDAYS[i]!;
    if (word === day || token === day || (word.length >= 5 && editDistance(word, day) <= 1)) return i;
  }
  return -1;
}

const num = (t: string | undefined): number | null => {
  if (t === undefined) return null;
  if (/^\d{1,2}$/.test(t)) return Number(t);
  return NUMBERS[t] ?? null;
};
const numLoose = (t: string | undefined) => num(t) ?? (t !== undefined ? num(SOUNDS_LIKE[t]) : null);

/** Reads a clock time starting at tokens[i]. "seven" means 7am only if they said morning. */
function clockAt(tokens: string[], i: number, morning: boolean): { minute: number; used: number } | null {
  if (tokens[i] === "noon") return { minute: 720, used: 1 };
  if (tokens[i] === "half" && tokens[i + 1] === "past") {
    const h = num(tokens[i + 2]);
    if (h !== null && h >= 1 && h <= 12) return { minute: toDayMinute(h, 30, tokens[i + 3], morning), used: 3 };
  }
  const colon = /^(\d{1,2}):(\d{2})$/.exec(tokens[i] ?? "");
  if (colon) return { minute: toDayMinute(Number(colon[1]), Number(colon[2]), tokens[i + 1], morning), used: 1 };
  const hour = num(tokens[i]);
  if (hour === null || hour < 1 || hour > 12) return null;
  const mins = num(tokens[i + 1]);
  const hasMins = mins !== null && (mins === 15 || mins === 30);
  return { minute: toDayMinute(hour, hasMins ? mins : 0, tokens[i + (hasMins ? 2 : 1)], morning), used: hasMins ? 2 : 1 };
}

/** Nobody means 3am. Without am/pm: 1-6 is afternoon or evening, 7-11 morning, 12 noon. */
function toDayMinute(h: number, m: number, suffix: string | undefined, morning: boolean): number {
  const base = (h % 12) * 60 + m;
  if (suffix === "am" || morning) return h === 12 ? 720 + m : base;
  if (suffix === "pm") return base + 720;
  return h === 12 || h <= 6 ? base + 720 : base;
}

export function parseWhen(text: string, ctx: Pick<ListenContext, "todayWeekday" | "nowMinute">): When | null {
  const tokens = normalise(text).split(" ");
  const days = new Set<number>();
  const ahead = (wd: number) => (wd - ctx.todayWeekday + 7) % 7;
  let from: number | null = null, to: number | null = null, exact: number | undefined;
  let part: [number, number] | null = null;
  let evening = false;
  const nextWeek = tokens.some((t, i) => t === "next" && tokens[i + 1] === "week");

  for (const [i, t] of tokens.entries()) {
    const wd = weekdayOf(t);
    if (wd >= 0) days.add(ahead(wd) + (nextWeek ? 7 : 0));
    else if (t === "today" || t === "tonight") days.add(0);
    else if (t === "tomorrow") days.add(1);
    else if (t === "weekend") { days.add(ahead(6)); days.add(ctx.todayWeekday === 0 ? 0 : ahead(6) + 1); }
    else if (t === "weeknight" || t === "weeknights" || t === "weekday" || t === "weekdays") {
      for (let d = 0; d < 7; d++) { const w = (ctx.todayWeekday + d) % 7; if (w > 0 && w < 6) days.add(d); }
      if (t.startsWith("weeknight")) part = PARTS.evening!;
    }
    const key = t.replace(/s$/, "");
    if (PARTS[key]) { part = PARTS[key]!; if (part[0] >= 17 * 60) evening = true; }
    // "after six" / "at nine" / "before noon" / "around ten"
    const morning = tokens.includes("morning") || tokens.includes("mornings");
    if (["after", "from", "past", "before", "by", "until", "till", "at", "around", "about"].includes(t)) {
      if (t === "past" && tokens[i - 1] === "half") continue;
      if ((t === "about" || t === "around") && tokens[i + 2] === "point") continue; // "about three point five"
      const c = clockAt(tokens, i + 1, morning);
      if (!c) continue;
      if (evening && c.minute < 720) c.minute += 720;
      if (t === "after" || t === "from" || t === "past") from = c.minute;
      else if (t === "before" || t === "by" || t === "until" || t === "till") to = c.minute;
      else exact = c.minute;
    }
  }

  if (nextWeek && days.size === 0) for (let d = 1; d <= 7; d++) days.add(ahead(1) === 0 ? 6 + d : ahead(1) + d - 1);
  if (days.size === 0 && from === null && to === null && exact === undefined && !part) return null;

  const when: When = {
    days: days.size ? [...days].filter((d) => d < 21).sort((a, b) => a - b) : null,
    fromMinute: from ?? part?.[0] ?? 6 * 60,
    toMinute: to ?? (from !== null ? Math.max(DAY_END, from) : part?.[1]) ?? DAY_END,
  };
  if (exact !== undefined) when.exactStart = exact;
  // "today at nine" said at noon, or "tonight at eight", means pm.
  if (when.exactStart !== undefined && when.exactStart < 720 && when.days?.length === 1 && when.days[0] === 0 && when.exactStart <= ctx.nowMinute)
    when.exactStart += 720;
  return when;
}

/** Spoken score to sets, as the speaker said it. Returns null unless every set is legal tennis. */
export function parseSets(text: string): Array<[number, number]> | null {
  const after = normalise(text).split(/\b(?:won|lost|beat|was|score|it)\b/).pop() ?? "";
  const nums = after.split(" ").filter((t) => !["all", "in", "a", "the", "tiebreak", "breaker", "and", "then"].includes(t)).map(numLoose);
  const values = nums.filter((n): n is number => n !== null);
  if (values.length < 2 || values.length % 2 || values.length > 6) return null;
  const sets: Array<[number, number]> = [];
  for (let i = 0; i < values.length; i += 2) sets.push([values[i]!, values[i + 1]!]);
  const legal = ([a, b]: [number, number], last: boolean) => {
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if ((hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6))) return true;
    return last && ((hi === 10 && lo <= 8) || (hi > 10 && hi - lo === 2)); // match tiebreak
  };
  return sets.every((s, i) => legal(s, i === 2)) ? sets : null;
}

const has = (t: string, ...patterns: RegExp[]) => patterns.some((p) => p.test(t));

export function understand(raw: string, ctx: ListenContext): Intent {
  const t = normalise(raw);
  if (!t) return { kind: "unknown", heard: raw };
  const when = parseWhen(t, ctx);
  const first = t.split(" ")[0]!;
  const saysYes = ["yes", "yeah", "yep", "yup", "sure", "ok", "okay", "definitely", "absolutely", "perfect", "please"].includes(first) ||
    has(t, /^(sounds|looks) (good|great)/, /^(book|lock|take) it\b/, /^let's (do|go)/, /^(do|go for) it\b/, /^that works/, /^i'm in\b/);
  const saysNo = ["no", "nope", "nah"].includes(first) || has(t, /^not (that|this|really|now)/, /^don't\b/, /^never ?mind/);
  const saysAnother = has(t, /\b(someone|somebody|anyone|anybody) else\b/, /\b(next|another|different) (one|person|player)\b/, /^(next|skip|pass)$/, /\bwho else\b/, /\bone else\b/);

  // Cancelling lets another person down, so a bare "yes" is never enough: the word has to be there.
  if (ctx.expecting === "cancel_confirmation") {
    if (!saysNo && has(t, /\bcancel (it|the match|the game|that)\b/, /^(yes |yeah )?cancel\b/)) return { kind: "cancel_confirmed" };
    if (saysNo || has(t, /\bkeep\b/)) return { kind: "no" };
  }

  if (has(t, /^start over\b/, /^started over\b/, /^start again\b/)) return { kind: "start_over" };
  if (has(t, /^(stop|goodbye|bye|that's all|i'm done|we're done|quiet)\b/)) return { kind: "stop" };
  if (has(t, /\b(say that|come) again\b/, /^repeat\b/, /^(what|sorry|pardon)( was that)?$/)) return { kind: "repeat" };

  if (has(t, /\b(i'm|i am) (parked|not driving|done driving)\b/)) return { kind: "driving", on: false };
  if (has(t, /\b(i'm|i am) (driving|in the car|on the road)\b/, /\bdriving mode\b/)) return { kind: "driving", on: true };

  if (saysAnother) return { kind: "another" };
  if (ctx.expecting === "yes_or_no") {
    // "Yes, but Sunday" and "no, Sunday" change the request; they do not answer it.
    if (when && (saysNo || has(t, /\b(but|instead|what about|how about|can we|could we|rather)\b/))) return { kind: "find", when, maxMiles: null };
    if (saysYes) return { kind: "yes" };
    if (saysNo) return { kind: "no" };
  }

  if (has(t, /\bcan't (make|play|do|come)\b/, /\bcannot (make|play|do)\b/, /\bcancel\b/, /\bhave to (pull out|bail)\b/, /\bi can't get there\b/)) return { kind: "cancel_match" };
  if (has(t, /\b(running|be|i'm|am) (\w+ )?(\w+ )?late\b/, /\brunning (behind|\w+ minutes)\b/)) {
    const m = /(\w+) minutes?\b/.exec(t);
    return { kind: "running_late", minutes: m ? num(m[1]) : null };
  }

  const won = has(t, /\b(i|we) (won|one)\b/, /\bbeat (him|her|them|\w+)\b/);
  const lost = has(t, /\b(i|we) lost\b/, /\bbeat me\b/);
  if (won || lost || has(t, /\b(record|report|enter|log|add)\b.*\bscore\b/, /\bscore was\b/))
    return { kind: "report_score", won: lost ? false : won ? true : null, sets: parseSets(t) };

  if (has(t, /\b(am i|my) (doing|record|rating|level|commitment|stats|reliab\w+)\b/, /\bhow am i doing\b/)) return { kind: "my_record" };
  if (has(t, /\b(next|upcoming) (match|game)\b/, /\bwhen (am i|do i) play/, /\bwhat's (coming up|on|next)\b/, /\bmy schedule\b/)) return { kind: "next_match" };
  if (has(t, /\binvite\b/, /\bbring a friend\b/, /\btell a friend\b/)) return { kind: "invite" };

  if (has(t, /\breliab\w+\b/, /\b(show|shows|turn|turns) up\b/, /\bflak(y|e)\b/, /\btrust\b/, /\bcommit\w*\b/)) return { kind: "ask", about: "commitment" };
  if (has(t, /\bhow (good|strong)\b/, /\bwhat level\b/, /\b(his|her|their) (level|rating)\b/)) return { kind: "ask", about: "level" };
  if (has(t, /\bhow (far|close)\b/, /\bwhere (is|are|do)\b/)) return { kind: "ask", about: "distance" };
  if (has(t, /\bwhat time\b/, /^when\b/)) return { kind: "ask", about: "when" };
  if (has(t, /\btell me (about|more)\b/, /\bwho (is|are) (that|they|he|she|this)\b/, /\bwho's (that|this)\b/)) return { kind: "ask", about: "who" };

  if (has(t, /\b(rematch|same time|again)\b/, /\bplay \w+ again\b/)) return { kind: "rematch", name: nameIn(t, ctx.names), when };
  if (when && has(t, /\bi(?:'m| am) (free|available|around|open)\b/, /\bi can play\b/, /\bmy availability\b/) && !has(t, /\bfind\b/))
    return { kind: "set_availability", when };

  if (has(t, /\bfind\b/, /\b(match|game|hit|opponent|partner)\b/, /\bplay\b/, /\bplays\b/, /\bwho's (near|around|free|available)\b/, /\bnear(by)?( me)?\b/, /\banyone\b/, /\bwithin \w+ miles?\b/)) {
    const miles = /within (\w+) miles?/.exec(t);
    return { kind: "find", when, maxMiles: miles ? num(miles[1]) : null };
  }
  if (has(t, /^help\b/, /\bwhat can (i|you)\b/, /\bhow does this work\b/)) return { kind: "help" };
  if (when) return { kind: "find", when, maxMiles: null };
  if (saysYes) return { kind: "yes" };
  if (saysNo) return { kind: "no" };
  return { kind: "unknown", heard: raw };
}

function nameIn(t: string, names: string[]): string | null {
  const tokens = t.split(" ");
  for (const n of names) {
    const want = n.toLowerCase();
    if (tokens.some((k) => k === want || (want.length >= 5 && editDistance(k, want) <= 1))) return n;
  }
  return null;
}
