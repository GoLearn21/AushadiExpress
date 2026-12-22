import { describe, expect, it } from "vitest";
import { BANDS, bandFor, display, seed, update, type Band, type Glicko } from "../src/rating.js";

const P = { maxPhi: 0.3, halfWidth: 0.5, floor: 2, ceiling: 5.5 };
const elo = (r: number) => (r - 1500) / 350 + 3, rd = (d: number) => d / 350;

describe("one Rating period", () => {
  it("reproduces Glickman's published example", () => {
    // glicko.net/glicko/glicko2.pdf: 1500/200 beats 1400/30, loses to 1550/100 and 1700/300.
    const after = update({ mu: elo(1500), phi: rd(200), sigma: 0.06 }, [
      { opponent: { mu: elo(1400), phi: rd(30), sigma: 0.06 }, score: 1 },
      { opponent: { mu: elo(1550), phi: rd(100), sigma: 0.06 }, score: 0 },
      { opponent: { mu: elo(1700), phi: rd(300), sigma: 0.06 }, score: 0 },
    ]);
    expect((after.mu - 3) * 350 + 1500).toBeCloseTo(1464.06, 1);
    expect(after.phi * 350).toBeCloseTo(151.52, 1);
    expect(after.sigma).toBeCloseTo(0.05999, 4);
  });
  it("gives the same digits whatever order results arrive in", () => {
    const me: Glicko = { mu: 3.5, phi: 0.4, sigma: 0.06 };
    const r = [3.8, 3.2, 3.51, 4.1, 2.9].map((mu, i) => ({ opponent: { mu, phi: 0.2 + i / 20, sigma: 0.06 }, score: (i % 2) as 0 | 1 }));
    expect(update(me, [r[3]!, r[0]!, r[4]!, r[2]!, r[1]!])).toEqual(update(me, r));
  });
  it("makes an idle rating less certain, never different", () => {
    const after = update({ mu: 3.5, phi: 0.3, sigma: 0.06 }, []);
    expect(after.mu).toBe(3.5); expect(after.phi).toBeGreaterThan(0.3);
  });
});

describe("what is shown", () => {
  it("is a range until we are sure, with no number hidden in it", () => {
    let g = seed("solid", "none", null);
    for (let i = 0; i < 4; i++) {
      g = update(g, [{ opponent: { mu: 3.5, phi: 0.3, sigma: 0.06 }, score: i % 2 ? 0 : 1 }]);
      expect(display(g, P)).not.toHaveProperty("level");
    }
  });
  it("follows certainty, not how many matches", () => {
    expect(display({ mu: 3.5, phi: 0.15, sigma: 0.06 }, P)).toEqual({ sure: true, level: 3.5, from: 3.2, to: 3.8 });
    expect(display({ mu: 3.5, phi: 0.55, sigma: 0.06 }, P)).toEqual({ sure: false, from: 3, to: 4 });
  });
  it.each(Object.keys(BANDS) as Band[])("stays on the scale and narrow enough to act on: %s", (b) => {
    const d = display(seed(b, "over_five", null), P);
    expect(d.from).toBeGreaterThanOrEqual(2); expect(d.to).toBeLessThanOrEqual(5.5); expect(d.to - d.from).toBeLessThanOrEqual(1.05);
  });
});

describe("starting level", () => {
  it("allows for rust, more the longer they were away", () => {
    expect((["none", "under_two", "two_to_five", "over_five"] as const).map((y) => +seed("solid", y, null).mu.toFixed(2))).toEqual([3.4, 3.3, 3.15, 3]);
  });
  it("trusts a stated number a little more than a picture", () => {
    expect(seed("solid", "none", 4)).toMatchObject({ mu: 3.9, phi: 0.7 });
    expect([2.5, 3.2, 3.8, 6].map(bandFor)).toEqual(["rusty", "steady", "sharp", "match_tough"]);
  });
});
