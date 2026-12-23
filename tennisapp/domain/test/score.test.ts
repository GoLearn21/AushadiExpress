import { describe, expect, it } from "vitest";
import type { ScoreReport } from "../src/canon.js";
import { plausible, ratingWeight, scoreWords, winner } from "../src/score.js";

const done = (...sets: Array<[number, number]>): ScoreReport => ({ outcome: "completed", sets });

describe("a finished score", () => {
  it.each([[done([6, 4], [6, 3])], [done([6, 4], [3, 6], [10, 7])], [done([6, 4], [3, 6], [1, 0])], [done([8, 6])], [done([4, 2], [4, 3])], [done([7, 6], [6, 7], [7, 5])]])("could have happened: %j", (r) => expect(plausible(r)).toBe(true));
  it.each([[done()], [done([6, 6])], [done([6, 4], [4, 6])], [done([3, 1])], [done([1, 0])], [done([6, 4], [1, 0], [6, 4])], [done([25, 23])], [done([6.5, 4])], [done([-1, 6])],
    [done([6, 0], [6, 0], [6, 0], [6, 0], [6, 0], [6, 0])]])("could not: %j", (r) => expect(plausible(r)).toBe(false));
  it("has the winner of the most sets", () => {
    expect(winner(done([6, 4], [3, 6], [10, 7]))).toBe(0);
    expect(winner(done([4, 6], [6, 3], [0, 1]))).toBe(1);
  });
});

describe("a match that stopped", () => {
  it("counts for the player who stayed if the other had to stop", () => {
    const r: ScoreReport = { outcome: "retired", sets: [[6, 4], [1, 2]], side: 0 };
    expect([plausible(r), winner(r), ratingWeight(r)]).toEqual([true, 1, 1]);
    expect([scoreWords(r, 0), scoreWords(r, 1)]).toEqual(["6–4, 1–2, you stopped early", "4–6, 2–1, they stopped early"]);
  });
  it("counts for nobody if they ran out of court", () => {
    const r: ScoreReport = { outcome: "unfinished", sets: [[6, 4], [3, 3]] };
    expect([plausible(r), winner(r), ratingWeight(r), scoreWords(r, 1)]).toEqual([true, null, 0, "4–6, 3–3, unfinished"]);
  });
  it("moves nobody's level if someone never came", () => expect(ratingWeight({ outcome: "walkover", side: 1 })).toBe(0));
});
