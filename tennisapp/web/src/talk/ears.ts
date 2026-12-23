/**
 * Listening. The app knows only this interface, so the model can change without touching the app:
 * hosted open Whisper for those who agree to it, Moonshine Tiny on the phone for everyone else (ADR-037).
 */
import { Endpointer } from "./endpoint.js";
import manifest from "./ears-files.json";
import { wav } from "./wav.js";

export type Listen = {
  /** How much quiet means they have finished. */
  quietMs: number;
  onLevel: (level: number) => void;
  /** The microphone has closed and the words are being worked out. */
  onClosed: () => void;
  /** "I've finished, use what you have." */
  finish: AbortSignal;
  /** Forget this turn. */
  signal: AbortSignal;
};
export type Ears = {
  /** Call from the opening tap, or iPhones keep it silent. Can be called again after a failure. */
  prepare(onProgress: (fraction: number) => void): Promise<void>;
  /** What was said, or null if nobody spoke. */
  listen(o: Listen): Promise<string | null>;
};

const RATE = 16_000;
const FRAME = 512;
const PREROLL = 10;
const file = (path: string) => new URL(import.meta.env.BASE_URL + path, document.baseURI).href;
const BASE = file(`ears/${manifest.version}/`);
const GIVE_UP_MS = 8000, MAX_MS = 15_000;

type Model = { loadModel(): Promise<void>; generate(audio: Float32Array): Promise<string> };

/** Everything but the words themselves: one microphone, opened per turn and closed before Rally speaks. */
function earsWith(m: { load(onProgress: (fraction: number) => void): Promise<void>; words(audio: Float32Array, signal: AbortSignal): Promise<string | null> }): Ears {
  let audio: AudioContext | null = null;
  return {
    async prepare(onProgress) {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no microphone here");
      // Created inside the tap, or iPhones keep it silent.
      audio ??= new AudioContext({ sampleRate: RATE });
      void audio.resume();
      await m.load(onProgress);
    },
    async listen(o) {
      if (!audio) throw new Error("prepare() first");
      // On iOS 27 the phone's own voice mutes any open microphone (research/28).
      await audio.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      try {
        const frames = await capture(audio, stream, o);
        stream.getTracks().forEach((t) => t.stop());
        o.onClosed();
        return frames && (await m.words(frames, o.signal))?.trim() || null;
      } finally {
        stream.getTracks().forEach((t) => t.stop());
      }
    },
  };
}

export const onDeviceEars = (): Ears => ears({ hosted: () => false, hear: async () => null });

/**
 * Sends each sentence to our own server, which holds the key and keeps no sound. If that can't be
 * done, or they chose not to, the phone listens by itself; the first time, it has to fetch how (50 MB).
 */
export function ears(o: { hosted(): boolean; hear(wav: Uint8Array, signal: AbortSignal): Promise<string | null> }): Ears {
  let model: Promise<Model> | null = null, alone = false;
  const own = (onProgress: (f: number) => void = () => {}) => (model ??= load(onProgress).catch((e) => { model = null; throw e; }));
  return earsWith({
    async load(onProgress) { if (alone || !o.hosted()) await own(onProgress); },
    async words(audio, signal) {
      if (!alone && o.hosted()) {
        try { return await o.hear(wav(audio, RATE), signal); }
        catch (e) { if (signal.aborted) throw e; alone = true; }
      }
      return (await own()).generate(audio);
    },
  });
}

async function capture(ctx: AudioContext, stream: MediaStream, { quietMs, onLevel, finish, signal }: Listen): Promise<Float32Array | null> {
  if (signal.aborted) return null;
  // Registering twice on one context throws; the first registration is the one that counts.
  if (!registered.has(ctx)) { await ctx.audioWorklet.addModule(file("frames.js")); registered.add(ctx); }
  if (signal.aborted) return null;

  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "frames", { numberOfOutputs: 0 });
  const end = new Endpointer({ frameMs: (FRAME / RATE) * 1000, endMs: quietMs, giveUpMs: GIVE_UP_MS, maxMs: MAX_MS });
  const kept: Float32Array[] = [];
  let speaking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await new Promise<Float32Array | null>((resolve) => {
      signal.addEventListener("abort", () => resolve(null), { once: true });
      finish.addEventListener("abort", () => resolve(speaking ? join(kept) : null), { once: true });
      // The endpointer counts sound, and a call or a locked phone stops the sound: count time as well.
      timer = setTimeout(() => resolve(speaking ? join(kept) : null), MAX_MS + 1000);
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        const level = Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length);
        onLevel(level);
        kept.push(data);
        const now = end.push(level);
        speaking ||= now === "speaking";
        if (!speaking && kept.length > PREROLL) kept.shift();
        if (now === "finished") resolve(join(kept));
        if (now === "nothing") resolve(null);
      };
      source.connect(node);
    });
  } finally {
    clearTimeout(timer);
    node.port.onmessage = null;
    source.disconnect();
  }
}
const registered = new WeakSet<AudioContext>();

function join(frames: Float32Array[]): Float32Array {
  const all = new Float32Array(frames.length * FRAME);
  frames.forEach((f, i) => all.set(f, i * FRAME));
  return all;
}

async function load(onProgress: (fraction: number) => void): Promise<Model> {
  await download(onProgress);
  const lib = await import(/* @vite-ignore */ `${BASE}moonshine.min.js`);
  lib.Settings.BASE_ASSET_PATH.MOONSHINE = BASE;
  lib.Settings.BASE_ASSET_PATH.ONNX_RUNTIME = BASE;
  const m: Model = new lib.MoonshineModel("model/tiny");
  await m.loadModel();
  // The first run compiles; do it on silence so the first real answer is quick.
  await m.generate(new Float32Array(RATE));
  return m;
}

/** Pulls the files into the browser cache first, so the wait can be shown honestly. */
async function download(onProgress: (fraction: number) => void) {
  const { files } = manifest;
  const got = files.map(() => 0), size = files.map(() => 0);
  await Promise.all(files.map(async (f, i) => {
    const r = await fetch(BASE + f);
    // A missing file can come back as the app's own page.
    if (!r.ok || !r.body || r.headers.get("content-type")?.includes("html")) throw new Error(`could not load ${f}`);
    size[i] = Number(r.headers.get("content-length")) || 12_000_000;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got[i]! += value.length;
      onProgress(Math.min(1, got.reduce((a, b) => a + b) / size.reduce((a, b) => a + b)));
    }
  }));
}
