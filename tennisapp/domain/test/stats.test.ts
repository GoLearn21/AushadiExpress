import { describe, expect, it } from "vitest";
import { wilson } from "../src/stats.js";

const four = (x: number) => Math.round(x * 10_000) / 10_000;

describe("how sure a rate is", () => {
  // Published values: Newcombe 1998, Statistics in Medicine 17:857, table I, method 3.
  it.each([[81, 263, 0.2553, 0.3662], [15, 148, 0.0624, 0.1605], [0, 20, 0, 0.1611], [1, 29, 0.0061, 0.1718]])("%i of %i is between %f and %f", (k, n, low, high) => {
    const w = wilson(k, n);
    expect([w.rate, four(w.low), four(w.high)]).toEqual([k / n, low, high]);
  });
  it("never leaves 0 to 1, and is the same looked at the other way round", () => {
    const all = wilson(50, 50), none = wilson(0, 50);
    expect([all.high, none.low]).toEqual([1, 0]);
    expect(all.low).toBeCloseTo(1 - none.high, 12);
  });
  it.each([[0, 0], [3, 2], [-1, 5], [NaN, 5]])("has nothing to say about %f of %f", (k, n) => expect(() => wilson(k, n)).toThrow());
});
