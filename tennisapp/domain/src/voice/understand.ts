/**
 * Turns what the speech model heard into a small, closed set of intents.
 *
 * Deterministic on purpose: it costs nothing, runs on the phone, answers instantly, and can be
 * tested. What it cannot place comes back as `unknown`, and the app asks again instead of guessing.
 */

/** A spoken time preference. Days count forward from today; minutes are local, after midnight. */
export type When = {
  days: number[] | null; fromMinute: number; toMinute: number; exactStart?: number;
  /** Days ruled out, when that is how it was said: "any day but Monday". Already left out of `days`. */
  except?: number[];
  /** "Saturday morning or Sunday afternoon" is two windows. */
  also?: When[];
  /** "Tuesdays", "every Tuesday". */
  weekly?: true;
};

export type Intent =
  | { kind: "find"; when: When | null; maxMiles: number | null }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "another" }
  /** A different time for what is on the table: "yes, but Sunday". */
  | { kind: "other_time"; when: When }
  | { kind: "never_mind" }
  /** A calendar date. Days of the week are all we can place without guessing. */
  | { kind: "a_date" }
  | { kind: "block"; name: string | null; report: boolean }
  | { kind: "named"; name: string }
  | { kind: "are_you_real" }
  | { kind: "thanks" }
  | { kind: "late_another_day" }
  | { kind: "what_others_see" }
  | { kind: "whats_saved" }
  | { kind: "wait" }
  /** "Wrong day", with no better one given. */
  | { kind: "another_time" }
  | { kind: "not_offered"; what: "doubles" | "filter" | "move" }
  | { kind: "ask"; about: "commitment" | "level" | "distance" | "when" | "who" | "private"; name: string | null }
  | { kind: "next_match" }
  | { kind: "cancel_match"; name: string | null; when: When | null }
  | { kind: "cancel_confirmed" }
  | { kind: "running_late"; minutes: number | null }
  | { kind: "set_availability"; when: When }
  | { kind: "report_score"; won: boolean | null; sets: Array<[number, number]> | null }
  | { kind: "rematch"; name: string | null; when: When | null }
  | { kind: "my_record" }
  | { kind: "invite" }
  | { kind: "repeat" }
  | { kind: "driving"; on: boolean; when?: When }
  | { kind: "help" }
  | { kind: "stop" }
  | { kind: "start_over" }
  | { kind: "unknown"; heard: string };

export type Expecting = "anything" | "yes_or_no" | "cancel_confirmation" | "a_name";

export type ListenContext = {
  /** 0 = Sunday. */
  todayWeekday: number;
  nowMinute: number;
  expecting: Expecting;
  /** First names that make sense right now, so a near miss can still land. */
  names: string[];
  /** What a yes would be saying yes to. */
  table?: { kind: string; name: string | null; slot: number | null };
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
    .replace(/\b(\d)\.(\d)\b/g, "$1 point $2")
    .replace(/\b(\d{1,2})(am|pm)\b/g, "$1 $2")
    .replace(/\b([ap])\.\s?m\.?/g, "$1m")
    .replace(/[^a-z0-9:' ]+/g, " ")
    .replace(/\bsome one\b/g, "someone")
    .replace(/\b(can|don|won|doesn|isn|didn|wouldn|couldn)t\b/g, "$1't")
    .replace(/\bim\b/g, "i'm")
    .replace(/\bo'? ?clock\b/g, "oclock")
    // Day names as speech models break them.
    .replace(/\b(sad|sat) (today|day)\b/g, "saturday").replace(/\b(sun|son) day\b/g, "sunday")
    .replace(/\bfry day\b/g, "friday").replace(/\b(wins|when's|wednes) day\b/g, "wednesday")
    .replace(/\b(thirst|thurs) day\b/g, "thursday").replace(/\b(tues|choose) day\b/g, "tuesday").replace(/\bno[- ]show(ed|s)?\b/g, "noshow").replace(/\bthirsty\b/g, "thursday").replace(/\bmon day\b/g, "monday").replace(/\b(satur|wendy's) day\b/g, (_, d) => (d === "satur" ? "saturday" : "wednesday"))
    .replace(/\bchews day\b/g, "tuesday").replace(/\bat too\b/g, "at two").replace(/\bafter sicks\b/g, "after six").replace(/\bat ate\b/g, "at eight")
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
  if (tokens[i] === "quarter" && (tokens[i + 1] === "past" || tokens[i + 1] === "to")) {
    const h = num(tokens[i + 2]);
    if (h !== null && h >= 1 && h <= 12) return { minute: toDayMinute(h, 0, tokens[i + 3], morning) + (tokens[i + 1] === "to" ? -15 : 15), used: 3 };
  }
  const colon = /^(\d{1,2}):(\d{2})$/.exec(tokens[i] ?? "");
  if (colon) return { minute: toDayMinute(Number(colon[1]), Number(colon[2]), tokens[i + 1], morning), used: 1 };
  const hour = num(tokens[i]);
  if (hour === null || hour < 1 || hour > 12) return null;
  const mins = num(tokens[i + 1]);
  const m = mins === 15 || mins === 30 ? mins : mins === 45 || (mins === 40 && tokens[i + 2] === "five") ? 45 : 0;
  const used = m === 0 ? 1 : m === 45 && mins === 40 ? 3 : 2;
  const suffix = tokens[i + used] === "oclock" ? tokens[i + used + 1] : tokens[i + used];
  return { minute: toDayMinute(hour, m, suffix, morning), used };
}

/** Nobody means 3am. Without am/pm: 1-6 is afternoon or evening, 7-11 morning, 12 noon. */
function toDayMinute(h: number, m: number, suffix: string | undefined, morning: boolean): number {
  if (h > 12) return (h % 24) * 60 + m;
  const base = (h % 12) * 60 + m;
  if (suffix === "am" || morning) return h === 12 ? 720 + m : base;
  if (suffix === "pm") return base + 720;
  return h === 12 || h <= 6 ? base + 720 : base;
}

type Today = Pick<ListenContext, "todayWeekday" | "nowMinute">;

export function parseWhen(text: string, ctx: Today): When | null {
  const t = normalise(text);
  // "Saturday, no wait, Sunday": the last thing said is what they mean.
  const cut = /^(.*?)\b(?:no wait|wait no|no actually|actually no|i mean|i meant|scratch that|make that|actually|sorry|wait|no)\b(.*)$/.exec(t);
  if (cut) {
    const before = parseWhen(cut[1]!, ctx), after = parseWhen(cut[2]!, ctx);
    if (before && after) return after.days ? after : { ...after, days: before.days, ...(before.except && { except: before.except }) };
  }
  // "Saturday morning or Sunday afternoon": two windows, but only when each half names its own time.
  const halves = t.split(/\b(?:or|and)\b/).map((h) => parseOne(h, ctx));
  if (halves.length > 1 && halves.every((h) => h?.when.days && !h.when.except && h.timed)) {
    const [head, ...rest] = halves.map((h) => h!.when);
    return { ...head!, also: rest };
  }
  return parseOne(t, ctx)?.when ?? null;
}

const RULES_OUT = new Set(["not", "except", "excluding", "besides", "but", "can't", "don't", "never", "isn't", "without", "busy", "nothing"]);

/** "not Sunday", "any day but Monday", "I can't do Fridays", "Saturday doesn't work". */
function ruledOut(tokens: string[], i: number): boolean {
  for (let j = i - 1; j >= Math.max(0, i - 7); j--) {
    const w = tokens[j]!;
    if (w === "no") return j === i - 1 && /[^s]s$/.test(tokens[i]!);
    if (w === "but") return ["day", "time", "anytime", "days", "anything", "any"].includes(tokens[j - 1] ?? "");
    if (RULES_OUT.has(w)) return true;
    if (!["on", "for", "do", "make", "play", "in", "the", "this", "next", "or", "before", "after", "at", "want", "free", "available", "around", "to", "i'm"].includes(w) && weekdayOf(w) < 0) return false;
  }
  const after = tokens.slice(i + 1, i + 3).join(" ");
  return /^(doesn't|won't|isn't|(is|are) (out|bad|no))/.test(after);
}

function parseOne(raw: string, { todayWeekday, nowMinute }: Today): { when: When; timed: boolean } | null {
  // A level is not a time: "someone around four point five".
  const text = raw.replace(/\b(around |about |at )?\w+ point \w+\b/g, " ").replace(/\s+/g, " ");
  const tokens = text.trim().split(" ");
  const days = new Set<number>(), out = new Set<number>(), byName = new Set<number>();
  const ahead = (wd: number) => (wd - todayWeekday + 7) % 7;
  // Weeks run Monday to Sunday, so "next Friday" is the Friday of next week. The reply says so.
  const nextWeek = (wd: number) => (((8 - todayWeekday) % 7) || 7) + ((wd + 6) % 7);
  let from: number | null = null, to: number | null = null, exact: number | undefined;
  let part: [number, number] | null = null;
  let byWeekday = false;
  const said = (...words: string[]) => words.some((w) => tokens.includes(w));
  const evening = said("evening", "evenings", "tonight", "night", "nights");
  const morning = said("morning", "mornings");
  const allNextWeek = / next week\b/.test(` ${text}`);
  const add = (d: number, i: number) => (ruledOut(tokens, i) ? out : days).add(d);

  for (const [i, t] of tokens.entries()) {
    const wd = weekdayOf(t);
    if (wd >= 0 || /^week(end|day|night)/.test(t)) byWeekday = true;
    if (wd >= 0) {
      const d = allNextWeek || tokens[i - 1] === "next" ? nextWeek(wd) : ahead(wd) + (/week from$/.test(tokens.slice(0, i).join(" ")) ? 7 : 0);
      add(d, i);
      // "Monday through Thursday"
      const last = ["through", "thru", "to"].includes(tokens[i + 1] ?? "") ? weekdayOf(tokens[i + 2] ?? "") : -1;
      if (last >= 0) for (let w = wd; w !== last; w = (w + 1) % 7) add(allNextWeek ? nextWeek(w) : ahead(w), i);
      if (d === 0) byName.add(0);
    }
    else if (t === "today" || t === "tonight") add(0, i);
    else if (t === "tomorrow") add(tokens[i - 1] === "after" && tokens[i - 2] === "day" ? 2 : 1, i);
    else if (t === "weekend" || t === "weekends") {
      if (tokens[i - 1] === "next") { add(nextWeek(6), i); add(nextWeek(0), i); }
      else { if (todayWeekday !== 0) add(ahead(6), i); add(todayWeekday === 0 ? 0 : ahead(6) + 1, i); }
    }
    else if (/^week(night|day)s?$/.test(t)) {
      for (let d = 0; d < 7; d++) { const w = (todayWeekday + d) % 7; if (w > 0 && w < 6) add(d, i); }
      if (t.startsWith("weeknight")) part = PARTS.evening!;
    }
    else if (t === "week" && tokens[i - 1] === "this") for (let d = 0; d <= (7 - todayWeekday) % 7; d++) add(d, i);

    const p = PARTS[t.replace(/s$/, "")];
    if (p) {
      if (tokens[i - 1] === "this") days.add(0);
      if (t.startsWith("lunch") && tokens[i - 1] === "before") to = 720;
      else if (t.startsWith("lunch") && tokens[i - 1] === "after") from = 13 * 60;
      else if (!ruledOut(tokens, i)) part = p;
      else if (p[0] <= 360) from = p[1];
      else to = p[0];
    }

    const lead = ["after", "from", "past", "before", "by", "until", "till", "at", "around", "about", "between"].includes(t);
    // "Sunday nine", "nine thirty am": a clock time with no "at".
    const bare = !lead && (num(t) !== null || t === "quarter" || /^\d{1,2}:\d{2}$/.test(t)) && !["half", "past", "at", "after", "before", "from", "between", "by", "until", "till", "around", "about", "quarter"].includes(tokens[i - 1] ?? "") && !(t === "half" && tokens[i + 1] !== "past")
      && (t === "half" || t === "quarter" || t.includes(":") || /\b(can we do|could we do|make it|let's do|let's say|how about|what about)$/.test(tokens.slice(0, i).join(" ")) ||/^(am|pm|oclock)$/.test(tokens[i + 1] ?? "") || /^(am|pm)$/.test(tokens[i + 2] ?? "") || (i > 0 && (weekdayOf(tokens[i - 1]!) >= 0 || tokens[i - 1] === "tomorrow" || tokens[i - 1] === "today")));
    if (!lead && !bare) continue;
    if (t === "past" && tokens[i - 1] === "half") continue;
    if ((t === "about" || t === "around") && tokens[i + 2] === "point") continue; // "about three point five"
    const c = clockAt(tokens, bare ? i : i + 1, morning);
    if (!c) continue;
    if (evening && c.minute < 720) c.minute += 720;
    if (bare) { if (from === null && to === null) exact ??= c.minute; continue; }
    const not = ruledOut(tokens, i);
    if (["after", "from", "past", "between"].includes(t)) {
      if (not) { to = c.minute < 720 && c.minute > 360 && t === "after" ? c.minute + 720 : c.minute; continue; }
      // "After seven" on a weekday is after work.
      from = t === "after" && !morning && (c.minute === 420 || c.minute === 480) && tokens[i + 2] !== "am" && ![...days].some((d) => (todayWeekday + d) % 7 % 6 === 0) ? c.minute + 720 : c.minute;
      const j = i + 1 + c.used, link = tokens[j];
      const end = link === "to" || link === "and" || link === "until" || link === "till" ? clockAt(tokens, j + 1, false) : null;
      if (end && t !== "after") to = end.minute <= from ? end.minute + 720 : end.minute;
    } else if (["before", "by", "until", "till"].includes(t)) { if (not) from = c.minute; else to ??= c.minute; }
    else if (!not) exact = c.minute;
  }

  const soon = /\bin (an?|one|two|three|four|five|\d|half an) hours?\b/.exec(text);
  if (soon) {
    days.add(0);
    exact = Math.ceil((nowMinute + (soon[1] === "half an" ? 30 : /^an?$/.test(soon[1]!) ? 60 : num(soon[1])! * 60)) / 30) * 30;
  } else if (/\b(right|play|someone|free) now\b|\basap\b|\bsoon as possible\b/.test(text)) { days.add(0); from ??= nowMinute; }
  if (/\bafter work\b/.test(text)) { from ??= 17 * 60; part ??= PARTS.evening!; }
  if (/\bbefore work\b|\bfirst thing\b/.test(text)) to ??= 9 * 60;

  if (allNextWeek && days.size === 0) for (let wd = 0; wd < 7; wd++) days.add(nextWeek(wd));
  const timed = from !== null || to !== null || exact !== undefined || part !== null;
  if (days.size === 0 && out.size === 0 && !timed) return null;

  const except = days.size === 0 ? [...out].sort((a, b) => a - b) : [];
  const list = days.size ? [...days].filter((d) => !out.has(d))
    : out.size ? Array.from({ length: 14 }, (_, d) => d).filter((d) => !out.has(d % 7)) : null;
  const when: When = {
    days: list && list.filter((d) => d < 21).sort((a, b) => a - b),
    fromMinute: from ?? part?.[0] ?? 6 * 60,
    toMinute: to ?? (from !== null ? Math.max(DAY_END, from) : part?.[1]) ?? DAY_END,
  };
  // "I'm done at five, so tomorrow": from five, not at five.
  if (exact !== undefined && /\b(finish|finished|done|off|out)( work)? at\b/.test(text)) { when.fromMinute = exact < 720 ? exact + 720 : exact; exact = undefined; }
  if (except.length) when.except = except;
  if (days.size && byWeekday && /\b(every|each|usually|always)\b|\b(mon|tues|wednes|thurs|fri|satur|sun)days\b|\bweek(ends|days|nights)\b/.test(text)) when.weekly = true;
  if (exact !== undefined) when.exactStart = Math.round(exact / 30) * 30;
  // "Tuesday morning" said on a Tuesday afternoon is next Tuesday.
  if (byName.has(0) && when.days?.includes(0) && (when.exactStart ?? when.toMinute - 60) <= nowMinute)
    when.days = when.days.map((d) => (d === 0 ? 7 : d)).sort((a, b) => a - b);
  // "today at nine" said at noon, or "tonight at eight", means pm.
  if (when.days?.length === 1 && when.days[0] === 0 && when.exactStart !== undefined && when.exactStart < 720 && when.exactStart <= nowMinute) when.exactStart += 720;
  return { when, timed };
}

/** Does what they said agree with the time already on the table? */
function agrees(w: When, slot: number): boolean {
  const day = Math.floor(slot / 48), minute = (slot % 48) * 30;
  return [w, ...(w.also ?? [])].some((x) => (!x.days || x.days.includes(day)) &&
    (x.exactStart !== undefined ? x.exactStart === minute : x.fromMinute <= minute && minute < x.toMinute));
}

/** Spoken score to sets, as the speaker said it. Returns null unless every set is legal tennis. */
export function parseSets(text: string): Array<[number, number]> | null {
  for (const piece of normalise(text).replace(/\bin (two|three)( sets)?\b/g, " ").split(/\b(?:won|lost|beat|was|score|it)\b/).reverse()) {
    // "six to four" is six-four; "six to, six three" is six-two.
    const sets = setsIn(piece.replace(/\bto\b/g, " ")) ?? setsIn(piece);
    if (sets) return sets;
  }
  return null;
}

function setsIn(piece: string): Array<[number, number]> | null {
  const nums = piece.split(" ").filter((t) => !["all", "in", "a", "the", "tiebreak", "breaker", "and", "then"].includes(t)).map(numLoose);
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

/** Whole-sentence rules live in answerIn(): a yes is only a yes when nothing else was said. */
const YES = /\b(yes|yeah|yep|yup|yea|sure|ok|okay|definitely|absolutely|perfect|certainly|correct|totally|cool|great|fine|good)\b/;
/** Phrases that mean yes, including the ones built from a "no" or a "can't". */
const YES_PHRASE = /\b(no (problem|worries)( at all)?|not a problem|why not|can't wait|of course|all right|alright|for sure|sounds (good|great|fun|perfect|like a plan)|looks (good|great)|that works|works for me|i'm (in|down|game)|count me in|let's (do|go)( it| for it)?|do it|go (for it|ahead)|(book|lock|take) (it|that)( in)?|ask (him|her|them|away)|i can( make (it|that))?|i'd love to|love to|yes please|please do|that's (right|correct|it|fine)|i'll (take it|be there|play|do it)|i will|(booted|look it|but it)$|mm ?hmm|uh huh|mhm|that'd be (great|good|fine|perfect)|(tell|answer) (him|her|them) yes|i'd (love|like) that|^right$)\b(?!')/g;
const NO_PHRASE = /\b(definitely|absolutely|certainly|probably|sure) not\b|\byeah,? (no|i don't think so)\b/g;
/** The last three above are how speech models return "book it". */
const REFUSES = /\b(no|nope|nah|not|don't|can't|cannot|won't|wouldn't|couldn't|doesn't|isn't|never|unable|busy|pass|skip|too (far|late|early|strong|weak|soon|good)|i'm out)\b/;
const UNSURE = /\b(maybe|perhaps|depends|dunno|possibly|might|probably|not sure|don't know|let me (think|check|see|get back)|i think so|i guess|if|yet|wait|mean|meant|(can|could|do|should) i say no|say no)\b/;
/** Words that may sit beside a yes without changing it. Anything else and we ask again. */
const HARMLESS = new Set("um uh er like so well oh and then just i i'll i'd that that's this it one thanks thank you please the to with me do be there will let's go for him her them ask play match court time day good great fine cool awesome fun nice love would can make see at game on in is a works work really actually hey rally tennis right my".split(" "));

const TIME_WORD = /^(\d{1,2}(:\d{2})?|am|pm|oclock|noon|half|today|tomorrow|tonight|weekends?|after|before|mornings?|afternoons?|evenings?|nights?|next|week)$/;

/** Yes only when nothing else was said. A wrong yes costs a real person their morning; asking again costs a second. */
function answerIn(t: string, table: ListenContext["table"], agreed: boolean): "yes" | "no" | "unclear" | null {
  const plain = t.replace(NO_PHRASE, "no").replace(YES_PHRASE, "yes");
  const yes = YES.test(plain), no = REFUSES.test(plain);
  if (UNSURE.test(t)) return "unclear";
  if (yes && no) return "unclear";
  if (no) return "no";
  if (!yes) return null;
  const name = table?.name?.toLowerCase();
  const rest = plain.split(" ").filter((w) => !YES.test(w) && !HARMLESS.has(w) && w !== name && !(agreed && (TIME_WORD.test(w) || weekdayOf(w) >= 0 || num(w) !== null)));
  return rest.length ? "unclear" : "yes";
}

function minutesIn(t: string): number | null {
  if (/\bhalf an hour\b/.test(t)) return 30;
  if (/\ban hour\b/.test(t)) return 60;
  const m = /(?:(twenty|thirty|forty) )?(\w+) min(?:ute)?s?\b/.exec(t);
  if (!m) return null;
  const n = num(m[2]);
  return n === null ? null : (m[1] ? num(m[1])! : 0) + n;
}

export function understand(raw: string, ctx: ListenContext): Intent {
  const t = normalise(raw);
  if (!t) return { kind: "unknown", heard: raw };
  const unknown: Intent = { kind: "unknown", heard: raw };
  // The same words without the throat-clearing, for patterns that must start the sentence.
  const s = t.replace(/^((um|uh|er|well|so|hey|hi|hello|rally|oh|like|ok|okay|please|and|just) )+/, "");
  const when = parseWhen(t, ctx);
  const name = nameIn(t, ctx.names);
  const other = name !== null && name !== ctx.table?.name;

  if (ctx.expecting === "a_name") return name ? { kind: "named", name } : has(t, REFUSES) ? { kind: "never_mind" } : unknown;

  // Someone feeling unsafe is heard before anything else.
  const report = has(t, /\b(uncomfortable|unsafe|harass\w*|creep\w*|inappropriate|threat\w*|scared|aggressive|touched)\b/, /\breport (him|her|them|that|this|a|the) ?(guy|player|person|man|woman|\w+)?\b(?!.*\b(score|result|match|win)\b)/);
  if (report || has(t, /\b(never|don't|stop|not) (match|pair|offer|show|put|matching|pairing|offering)\w* (me )?(with |up with )?/, /\bblock\b/, /\bnever (want to )?play (with )?\w+ again\b/))
    return { kind: "block", name, report };

  // Cancelling lets another person down, so a bare "yes" is never enough: the word has to be there,
  // and nothing else may be. "What happens if I cancel it" is a question.
  if (ctx.expecting === "cancel_confirmation") {
    if (has(t, REFUSES, /\b(keep|leave)\b/)) return { kind: "no" };
    if (/^((yes|yeah|yep|ok|okay|sure|please|just|go ahead and|i guess|i want to|i need to|i have to|let's) )*cancel( (it|that|the match|the game|the match please|it please))?$/.test(t)) return { kind: "cancel_confirmed" };
    if (has(t, YES)) return { kind: "yes" };
    if (has(t, /\bcancel\b/)) return unknown;
  }

  if (has(s, /^start(ed)? (over|again)\b/, /\b(anyone|anybody) there$/) || /^(hi|hello|hey)( there| rally)?$/.test(t)) return { kind: "start_over" };
  if (has(s, /^(stop|goodbye|bye|that's all|that's it for now|quiet|be quiet)\b/, /^(i'm|we're) done$/) || has(t, /^(no )?(thanks|thank you)( that's all| bye| goodbye)$/, /\bturn (this|you|it) off\b/)) return { kind: "stop" };
  if (has(t, /\b(say that|come) again\b/, /^repeat\b/, /\b(repeat (that|please|it)|you repeat)\b/, /\bsay (it |that )?again\b/, /\bwhat did you say\b/, /\b(didn't|can't|couldn't) (catch|hear|get|understand) (that|you|it)\b/, /\b(more slowly|slower|speak up|louder)\b/, /^(what|sorry|pardon)( was that| did you say)?$/)) return { kind: "repeat" };
  if (has(t, /\bwho am i (talking|speaking) to\b/, /\b(are you|am i talking to|is this) (a |an )?(real|human|robot|bot|ai|person|machine|computer|recording)\b/)) return { kind: "are_you_real" };

  const seeking = has(t, /\b(find|someone|somebody|anyone|anybody|partner|opponent|players?)\b/, /\bwho's (at|near|around)\b/);
  // Only about yourself, only as a statement: this one is passed on straight away, even at the wheel.
  const talksOfLate = !has(s, /^(is|are|am|will|would|did|does|has|do)\b/) && has(t, /\brunning (\w+ ){0,5}late\b/, /\brunning behind\b/, /\b(i'll be|i'm|i am|i'm gonna be|going to be|gonna be|might be|we're|we'll be) (\w+ ){0,5}late\b(?! (morning|afternoon|evening|night|in|on))/);
  if (talksOfLate && !seeking && !has(t, /\b(free|available|play|not|too|won't|don't|hope|if|he|she|they)\b/)) return { kind: "running_late", minutes: minutesIn(t) };
  if (when?.days && !when.days.includes(0) && has(t, /\b(i'll|i'm|going to|gonna) (\w+ ){0,5}late on\b/)) return { kind: "late_another_day" };

  if (has(t, /\b(turn|switch) (off )?driving mode( off)?\b/) && has(t, /\boff\b/) || has(s, /^(yes )?(i'm|i am|we're) (now )?(parked|not driving|done driving|not in the car)\b(?! (until|till|when|if))/)) return { kind: "driving", on: false };
  if (has(t, /\b(i'm|i am) (driving|in the car|on the road)\b/, /\bdriving mode\b/)) return { kind: "driving", on: true, ...(when && (seeking || /\b(match|game|play)\b/.test(t)) && { when }) };
  if (has(t, /\bwhat's saved\b/, /\bwhat did (i|you) save\b/, /\bmy saved\b/)) return { kind: "whats_saved" };
  if (has(s, /^(never ?mind|forget (it|about it))\b/)) return { kind: "never_mind" };
  if (has(s, /^(hold on|hang on|one (sec|second|moment|minute)|give me a (sec|second|minute|moment)|wait|just a (sec|second|minute|moment)|let me (think|check|see))( a (sec|second|minute|moment))?( please)?$/)) return { kind: "wait" };
  if (/^(thanks|thank you)( so much| very much)?$/.test(t)) return { kind: "thanks" };

  if (has(t, /\b(see|sees|know|knows|shown|visible|public)\b/) && has(t, /\b(anyone|anybody|people|they|who|others?|players|everyone)\b/) && has(t, /\b(my|me|i|that|this)\b/) && !has(t, /\b(near|around|play|find)\b/)) return { kind: "what_others_see" };

  // About somebody else, including the questions we answer the same way for everyone.
  const them = "(he|she|they|him|her|them|sam|" + (ctx.names.map((n) => n.toLowerCase()).join("|") || "them") + ")";
  const aboutThem = new RegExp(`\\b${them}\\b`).test(t);
  if (has(t, /\b(phone|cell) number\b/, /\b(his|her|their) (number|address|email|last name|surname|age|job|instagram)\b/, /\bhow old\b/, /\b(single|married)\b/, /\blast name\b/) || (aboutThem && has(t, /\blives?\b/)))
    return { kind: "ask", name, about: "private" };
  if (has(t, /\breliab\w+\b/, /\bflak(y|e|es|ed)\b/, /\btrust (him|her|them|this)\b/, /\bnoshow\b/) && !has(t, /\bmy\b|\bam i\b/)
    || (aboutThem && has(t, /\b(show|shows|turn|turns|showed|turned) up\b/, /\bcommit\w*\b/) && !when)
    || (aboutThem && has(t, /^(\w+ )?(does|did|has|have|is|will|do|how|what|ever)\b/) && has(t, /\b(cancel|cancels|canceled|cancelled|noshow|miss|missed|misses|bail|bailed|bails|late|stood|standing|record)\b/)))
    return { kind: "ask", name, about: "commitment" };

  if (has(t, /\b(doubles|mixed)\b/)) return { kind: "not_offered", what: "doubles" };
  if (seeking && has(t, /\b(women|woman|female|girls?|ladies|men|male|guys only)\b/) || has(t, /\b(only|prefer|just) (women|men|a woman|a man)\b/)) return { kind: "not_offered", what: "filter" };

  if (has(t, /\b(move|reschedule|push|change) (it|my|the|that|this) ?(match|game|time)?\b/) && ctx.table?.kind !== "offer") return { kind: "not_offered", what: "move" };

  if (has(t, /\b(someone|somebody|anyone|anybody) else\b/, /\b(next|another|different|other) (one|person|player|option)s?\b/, /\b(who|anyone|one) else\b/) || /^(next|skip|pass|skip (him|her|them|that|this)( one)?)$/.test(s))
    return { kind: "another" };

  if (has(t, /\bdon't understand\b/)) return { kind: "help" };
  if (ctx.expecting === "yes_or_no") {
    const slot = ctx.table?.slot ?? null;
    const agreed = when !== null && slot !== null && agrees(when, slot) && !when.except;
    const answer = answerIn(t, ctx.table, agreed);
    const scoring = ctx.table?.kind === "score" || ctx.table?.kind === "scoring";
    if (scoring && (parseSets(t) || (scoreIn(t).won !== null || /^(yes )?(won|lost)$/.test(s)))) return { kind: "report_score", ...scoreIn(t) };
    if (!when && has(t, /\b(another|different|wrong|other) (day|time)\b/)) return { kind: "another_time" };
    // "I can't do Friday" about Friday's ask is a no, not a new time.
    if (when?.except && ctx.table?.kind === "incoming") return { kind: "no" };
    if (when && (!agreed || answer === null) && !other && !scoring && !has(t, /\b(find|search|look(ing)? for)\b/, /\bcancel\b/, /\blate\b/, /\bwon\b/, /\blost\b/)) return { kind: "other_time", when };
    if (answer === "yes" && !other) return { kind: "yes" };
    if (answer === "no" && !other && !has(t, /\bcancel (my|the)\b/)) return { kind: "no" };
    if (answer === "unclear" && !other && !/\b(what|who|where|when|how|is|are|does)\b/.test(s)) return unknown;
    if (/^cancel( (that|it))?$/.test(s)) return { kind: "never_mind" };
  }

  if (isDate(t)) return { kind: "a_date" };

  if (has(t, /\b(can't|cannot|won't|not going to|not gonna) (be able to )?(make|play|do|come|get there)\b/, /\bcancel\b/, /\b(pull|back|drop) out\b/, /\b(have|need|going) to bail\b/, /\bsomething (came|has come) up\b/) && !has(t, /\b(don't|not) cancel\b/))
    return { kind: "cancel_match", name, when };

  if (has(t, /\b(i|we|he|she|they) (won|one|lost)\b(?!')/, /\bbeat (me|him|her|them|\w+)\b/, /\b(record|report|enter|log|add|put in)\b.*\b(score|result)\b/, /\bscore (was|is)\b/) || (parseSets(t) && !when && ctx.table?.kind !== "offer" && ctx.table?.kind !== "incoming")) if (!seeking)
    return { kind: "report_score", ...scoreIn(t) };

  if (!seeking && has(t, /\bwhat level am i\b/, /\b(am i|my) (\w+ ){0,2}(doing|record|rating|level|commitment|stats|reliab\w+)\b/, /\bhow am i doing\b/, /\bam i reliable\b/)) return { kind: "my_record" };
  if (has(t, /\bnext (match|game)\b/, /\bupcoming\b/, /\b(when|what time|where|who) (am i|do i|are we|is my)\b/, /\b(where's|when's) my\b/, /\bwhat's (coming up|on|next)\b/, /\b(my|the) schedule\b/, /\bmy matches\b/, /^am i playing\b/, /\bdo i have (a|any) (match|game)/, /\bwho am i playing\b/)) return { kind: "next_match" };
  if (has(t, /\binvite\b/, /\b(bring|tell|add) a friend\b/, /\bmy (\w+) (join|sign up|play too)\b/)) return { kind: "invite" };

  if (has(t, /\bhow (good|strong)\b/, /\b(any|too) good\b/, /\bwhat level\b/, /\bwhat's (his|her|their) (level|rating)\b/, /\b(his|her|their) (level|rating)\b/)) return { kind: "ask", name, about: "level" };
  if (has(t, /\bhow (far|close)\b/, /\bwhere (is|are|do|would)\b/, /\bwhere's\b/, /\bhow many (miles|kilometers|minutes)\b/, /\bwhich court\b/, /\bwhat court\b/)) return { kind: "ask", name, about: "distance" };
  if (has(t, /\bwhat (time|day)\b/) || has(s, /^when\b/)) return { kind: "ask", name, about: "when" };
  if (has(t, /\btell me (about|more)\b/, /\bwho (is|are) (that|they|he|she|this|\w+)\b/, /\bwho's (that|this|he|she|\w+)$/)) return { kind: "ask", name, about: "who" };

  if (other && /^(no |yes |yeah )?\w+$/.test(s) || name && has(t, /\b(rematch|again|same time)\b/, /\b(what|how) about\b/, /\b(ask|play|with|instead|free|available|meant|want)\b/) || has(t, /\brematch\b/, /\bsame time\b/, /\bplay (him|her|them) again\b/))
    return { kind: "rematch", name, when };
  if (when && !seeking && has(t, /\bi(?:'m| am) (\w+ )?(free|available|around|open)\b/, /\bi can (usually |only |always )?(play|do)\b/, /\b(days?|time|week|\w+day) i can( play)?$/, /\bi have time\b/, /\bmy availability\b/, /\bi (usually |only )?(like|prefer) to play\b/))
    return { kind: "set_availability", when };

  if (seeking || has(t, /\b(match|game|hit|hitting|tennis|rally|sets)\b/, /\bplays?\b/, /\bwho's (near|around|free|available)\b/, /\bnear(by)?( me)?\b/, /\bwithin \w+ (miles?|minutes?)\b/)) {
    const miles = /within (\w+) miles?/.exec(t);
    return { kind: "find", when, maxMiles: miles ? num(miles[1]) : null };
  }
  if (has(s, /^help\b/) || has(t, /\bwhat can (i|you)\b/, /\bhow does this work\b/, /\bdon't understand\b/)) return { kind: "help" };
  if (when) return { kind: "find", when, maxMiles: null };
  // Nothing was asked, so only a short answer is an answer: "I've never done this" is not a no.
  const answer = t.split(" ").length <= 3 ? answerIn(t, ctx.table, false) : null;
  return answer === "yes" || answer === "no" ? { kind: answer } : unknown;
}

const isDate = (t: string) => /\b(january|february|april|june|july|august|september|october|november|december)\b|\b(march|may) (the )?(\d|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|twent|thirt)|\bthe \d{1,2}(st|nd|rd|th)\b|\bthe (twenty |thirty )(first|second|third|\w+th)\b/.test(t);

function scoreIn(t: string): { won: boolean | null; sets: Array<[number, number]> | null } {
  const lost = has(t, /\b(i|we) lost\b/, /\bbeat me\b/, /\b(he|she|they) (won|one)\b(?!')/);
  if (/^(yes )?(won|lost)$/.test(t)) return { won: /won/.test(t), sets: null };
  const won = has(t, /\b(i|we)( did)? (won|win|one)\b(?!')/, /\bbeat (?!me\b)\w+\b/, /\b(he|she|they) lost\b/);
  return { won: lost ? false : won ? true : null, sets: parseSets(t) };
}

function nameIn(t: string, names: string[]): string | null {
  const tokens = t.split(" ");
  for (const n of names) {
    const want = n.toLowerCase();
    if (tokens.some((k) => k === want || (want.length >= 5 && editDistance(k, want) <= 1))) return n;
  }
  return null;
}
