/**
 * Turns one spoken sentence into words with hosted open Whisper. The sound is held in memory for the
 * length of the request and nowhere else, and only for someone who has agreed to it (ADR-037).
 */
import type { PlayerCtx } from "../capability.js";
import { spend } from "../capability.js";
import { emit } from "../events.js";
import { refuse } from "../refusal.js";
import { CONSENTS } from "./messages.js";

const RATE = 16_000, HEADER = 44, MAX_SECONDS = 16;
/** What Whisper writes when it is given a noise instead of a sentence. */
const NOTHING = /^[\s.,!?♪-]*$|^\W*(thanks? (you )?(so much )?for watching|please subscribe|subtitles? by|\[?(music|applause|silence|blank_audio)\]?)/i;

export async function listen(ctx: PlayerCtx, input: { file: Uint8Array; type: string }): Promise<{ words: string | null }> {
  const { sql, me, deps } = ctx;
  const [last] = await sql<{ version: number; agreed: boolean }[]>`select version, agreed from consent where player_id = ${me.id} and kind = 'hosted_listening' order by at desc limit 1`;
  if (!last?.agreed || last.version !== CONSENTS.hosted_listening.version) refuse("no_consent");
  if (!ctx.policy.flags.hostedListening || !deps.providers.listeners.length) refuse("unavailable");
  const seconds = wavSeconds(input.file);
  if (seconds > MAX_SECONDS) refuse("too_long");
  await spend(ctx, me.id, "listening");

  // Names of courts and of people they already play, so "Oak Hill" and "Priya" are spelled right.
  const names = await sql<{ name: string }[]>`
    select name from facility where market_id = ${ctx.marketId} and active
    union select p.first_name from match m join player p on p.id = case when m.a_id = ${me.id} then m.b_id else m.a_id end
      where ${me.id} in (m.a_id, m.b_id) and m.state in ('asked', 'scheduled') limit 30`;
  const began = performance.now();
  for (const l of deps.providers.listeners) {
    try {
      const { text } = await l.hear(input.file, input.type, names.map((n) => n.name), AbortSignal.timeout(8000));
      const words = NOTHING.test(text) ? null : text.trim().slice(0, 300);
      await emit(ctx, "listened", { ms: Math.round(performance.now() - began), audio_ms: Math.round(seconds * 1000), empty: words === null, host: l.name });
      return { words };
    } catch (e) {
      deps.log({ level: "warn", req_id: ctx.reqId, listener: l.name, message: e instanceof Error ? e.message : "failed" });
    }
  }
  return refuse("unavailable");
}

/** Only the one format our own app sends: 16-bit mono at 16 kHz. Anything else isn't ours. */
function wavSeconds(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (b.length <= HEADER || tag(0) !== "RIFF" || tag(8) !== "WAVE" || v.getUint16(20, true) !== 1 || v.getUint16(22, true) !== 1 || v.getUint32(24, true) !== RATE || v.getUint16(34, true) !== 16) refuse("bad_input");
  return (b.length - HEADER) / 2 / RATE;
}
