import { describe, it, expect } from "vitest";
import { Endpointer, type Heard } from "../src/talk/endpoint.js";

const run = (levels: number[], endMs = 1000) => {
  const e = new Endpointer({ frameMs: 32, endMs, giveUpMs: 8000, maxMs: 15_000 });
  let at = 0, last: Heard = "waiting";
  for (const l of levels) { last = e.push(l); at += 32; if (last === "finished" || last === "nothing") break; }
  return { last, at };
};
const ms = (n: number, level: number) => Array.from({ length: Math.round(n / 32) }, () => level);

describe("knowing when someone has finished", () => {
  it("ends a little after they stop", () => {
    const r = run([...ms(500, 0.002), ...ms(1500, 0.1), ...ms(3000, 0.002)]);
    expect(r.last).toBe("finished"); expect(r.at).toBeGreaterThan(2900); expect(r.at).toBeLessThan(3150);
  });
  it("waits through a breath in the middle", () =>
    expect(run([...ms(800, 0.1), ...ms(600, 0.002), ...ms(800, 0.1), ...ms(300, 0.002)]).last).toBe("speaking"));
  it("ignores a click or a cough of a tenth of a second", () => expect(run([...ms(96, 0.3), ...ms(1500, 0.002)]).last).toBe("waiting"));
  it("still ends in a noisy car", () =>
    expect(run([...ms(1500, 0.02), ...ms(1200, 0.15), ...ms(2500, 0.02)]).last).toBe("finished"));
  it("hears someone who starts talking at once", () => expect(run([...ms(1200, 0.12), ...ms(2000, 0.003)]).last).toBe("finished"));
  it("does not take road noise for speech", () => expect(run(ms(9000, 0.025)).last).toBe("nothing"));
  it("gives up when nobody speaks", () => { const r = run(ms(12_000, 0.002)); expect(r.last).toBe("nothing"); expect(r.at).toBe(8000); });
  it("gets used to a loud, steady roar instead of recording all of it", () => expect(run(ms(15_000, 0.09)).at).toBeLessThan(6000));
  it("does not get used to a long answer", () => {
    const syllables = Array.from({ length: 40 }, () => [...ms(160, 0.12), ...ms(64, 0.02)]).flat();
    expect(run(syllables, 900).last).toBe("speaking");
  });
  it("never listens for ever", () => expect(run(Array.from({ length: 90 }, () => [...ms(160, 0.12), ...ms(64, 0.02)]).flat()).at).toBeLessThanOrEqual(15_008));
});
