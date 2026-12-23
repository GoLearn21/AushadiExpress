import { expect, it } from "vitest";
import { wav } from "../src/talk/wav.js";

it("writes a 16 kHz, 16-bit, one-channel recording that says how long it is", () => {
  const b = wav(new Float32Array([0, 1, -1, 2]), 16_000), v = new DataView(b.buffer);
  expect(new TextDecoder().decode(b.subarray(0, 4)) + new TextDecoder().decode(b.subarray(8, 16))).toBe("RIFFWAVEfmt ");
  expect([v.getUint32(4, true), v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([44, 1, 1, 16_000, 16, 8]);
  expect([44, 46, 48, 50].map((at) => v.getInt16(at, true))).toEqual([0, 32767, -32767, 32767]);
});
