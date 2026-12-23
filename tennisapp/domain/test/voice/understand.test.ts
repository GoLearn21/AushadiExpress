import { describe, it, expect } from "vitest";
import { parseSets, parseWhen, understand, type Expecting } from "../../src/voice/understand.js";

const TUESDAY_NOON = { todayWeekday: 2, nowMinute: 720 };
const u = (t: string, expecting: Expecting = "anything") => understand(t, { ...TUESDAY_NOON, expecting, names: ["Maya", "Jordan", "Priya"] });

/**
 * Verbatim output of the open-source speech model (Moonshine tiny) on three synthetic voices,
 * recorded 2026-12-22. These are the mistakes the app really has to live with.
 */
describe("understands what the speech model actually returned", () => {
  const sat = { days: [4], fromMinute: 360, toMinute: 720 };
  it.each([
    ["Find me a match this Saturday morning.", "find"],
    ["Find me, a match, Miss Saturday morning.", "find"],
    ["Whose near me that plays about three point five.", "find"],
    ["Somewhere within five miles at Pieve Montpark,", "find"],
    ["Can we do Sunday at nine instead?", "find"],
    ["Is she reliable?", "ask"],
    ["Tell me about Jordan Raises.", "ask"],
    ["Same time next week with Priya.", "rematch"],
    ["Start over,", "start_over"], ["Started over.", "start_over"],
    ["What's my next match?", "next_match"],
    ["I am running ten minutes late,", "running_late"],
    ["I can't make it to-morrow.", "cancel_match"], ["I can't make it to Monroe.", "cancel_match"],
    ["I won six, four, three, six, ten, seven.", "report_score"],
  ])("%s", (heard, kind) => expect(u(heard).kind).toBe(kind));

  it.each(["Yes, but it.", "Yes, booted.", "Yes, look it."])("an answer to an offer: %s", (h) =>
    expect(u(h, "yes_or_no").kind).toBe("yes"));
  it.each(["No, not that one, son one else.", "No, not that one, some one else."])("someone else: %s", (h) =>
    expect(u(h, "yes_or_no").kind).toBe("another"));

  it("reads the time out of the request", () =>
    expect(u("Find me a match this Saturday morning.")).toEqual({ kind: "find", when: sat, maxMiles: null }));
  it("reads the distance", () => expect(u("Somewhere within five miles at Piedmont Park,")).toMatchObject({ maxMiles: 5 }));
  it("does not mistake a level for a time", () => expect(u("Who's near me that plays about three point five")).toMatchObject({ kind: "find", when: null }));
  it("reads the score", () => expect(u("I won six, four, three, six, ten, seven.")).toEqual({ kind: "report_score", won: true, sets: [[6, 4], [3, 6], [10, 7]] }));
});

describe("answers in context", () => {
  it("a yes with a change is a change, not a yes", () => {
    expect(u("yes but can we do Sunday", "yes_or_no")).toMatchObject({ kind: "other_time", when: { days: [5] } });
    expect(u("no, Thursday after six", "yes_or_no")).toMatchObject({ kind: "other_time", when: { days: [2], fromMinute: 1080 } });
  });
  it("cancelling needs the word; a bare yes is not enough", () => {
    expect(u("yes", "cancel_confirmation").kind).not.toBe("cancel_confirmed");
    expect(u("cancel it", "cancel_confirmation").kind).toBe("cancel_confirmed");
    expect(u("no don't cancel it", "cancel_confirmation").kind).toBe("no");
    expect(u("keep it", "cancel_confirmation").kind).toBe("no");
  });
  it("road noise is unknown, not a guess", () => {
    for (const s of ["", "uh", "turn left in four hundred feet", "the the the"]) expect(u(s, "yes_or_no").kind).toBe("unknown");
  });
});

describe("times the way people say them", () => {
  const w = (t: string) => parseWhen(t, TUESDAY_NOON);
  it.each([
    ["Tuesday and Thursday after six", { days: [0, 2], fromMinute: 1080, toMinute: 1320 }],
    ["tomorrow evening", { days: [1], fromMinute: 1020, toMinute: 1320 }],
    ["this weekend", { days: [4, 5], fromMinute: 360, toMinute: 1320 }],
    ["Saturday before noon", { days: [4], fromMinute: 360, toMinute: 720 }],
    ["any weeknight", { days: [0, 1, 2, 3, 6], fromMinute: 1020, toMinute: 1320 }],
  ])("%s", (t, want) => expect(w(t)).toEqual(want));
  it.each([["Sunday at nine", 540], ["Sunday at 9am", 540], ["Sunday at half past six", 1110], ["Sunday at 6:30 pm", 1110],
    ["Sunday at seven in the morning", 420], ["Sunday evening at eight", 1200], ["Sunday at noon", 720]])("%s", (t, m) => expect(w(t)?.exactStart).toBe(m));
  it("next week means next week", () => expect(w("Thursday next week")?.days).toEqual([9]));
  it("tonight at eight is pm", () => expect(w("tonight at eight")?.exactStart).toBe(1200));
  it("no time is null", () => expect(w("find me someone good")).toBeNull());
});

describe("scores", () => {
  it.each([["we lost 6-4 6-3", [[6, 4], [6, 3]]], ["I won seven six, six love", [[7, 6], [6, 0]]], ["won six four for six ten ate", [[6, 4], [4, 6], [10, 8]]]])("%s", (t, s) => expect(parseSets(t)).toEqual(s));
  it.each(["I won six five", "I won six", "I won nine two six four", "I won"])("rejects what is not tennis: %s", (t) => expect(parseSets(t)).toBeNull());
});
