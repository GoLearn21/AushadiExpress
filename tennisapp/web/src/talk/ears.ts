/**
 * Listening. The app knows only this interface, so the model can change without touching the app:
 * Moonshine on the phone now, a larger Moonshine or a hosted Whisper later (research/22, /28).
 */
import { Endpointer } from "./endpoint.js";

export type Listen = {
  /** A yes or no ends sooner than an open answer. */
  short: boolean;
  onLevel: (level: number) => void;
  /** The microphone has closed and the words are being worked out. */
  onClosed: () => void;
  /** Aborting with reason "done" means "I've finished, use what you have". */
  signal: AbortSignal;
};
export type Ears = {
  /** Call from the opening tap: it may ask for the microphone. */
  prepare(onProgress: (fraction: number) => void): Promise<void>;
  /** What was said, or null if nobody spoke. */
  listen(o: Listen): Promise<string | null>;
};
export const DONE = "done";

const RATE = 16_000;
const FRAME = 512;
const PREROLL = 10;
const BASE = `${import.meta.env.BASE_URL}ears/`;
const FILES = ["moonshine.min.js", "ort-wasm-simd-threaded.jsep.wasm", "model/tiny/quantized/encoder_model.onnx", "model/tiny/quantized/decoder_model_merged.onnx"];

const WORKLET = `registerProcessor("frames", class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(${FRAME}); this.n = 0; }
  process([input]) {
    const c = input[0];
    if (c) for (const x of c) { this.b[this.n++] = x; if (this.n === ${FRAME}) { this.port.postMessage(this.b.slice()); this.n = 0; } }
    return true;
  }
});`;

type Model = { loadModel(): Promise<void>; generate(audio: Float32Array): Promise<string> };

export function onDeviceEars(): Ears {
  let audio: AudioContext | null = null;
  let model: Promise<Model> | null = null;

  const microphone = () => navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  return {
    async prepare(onProgress) {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no microphone here");
      // Created inside the tap, or iPhones keep it silent.
      audio ??= new AudioContext({ sampleRate: RATE });
      const resumed = audio.resume();
      const stream = await microphone();
      stream.getTracks().forEach((t) => t.stop());
      await resumed;
      model ??= load(onProgress).catch((e) => { model = null; throw e; });
      await model;
    },

    async listen(o) {
      const ctx = audio, ready = model;
      if (!ctx || !ready) throw new Error("prepare() first");
      // The microphone is opened per turn and closed before Rally speaks: on iOS 27 the phone's own
      // voice mutes any open microphone (research/28).
      const stream = await microphone();
      try {
        const frames = await capture(ctx, stream, o);
        stream.getTracks().forEach((t) => t.stop());
        o.onClosed();
        return frames && ((await (await ready).generate(frames)).trim() || null);
      } finally {
        stream.getTracks().forEach((t) => t.stop());
      }
    },
  };
}

async function capture(ctx: AudioContext, stream: MediaStream, { short, onLevel, signal }: Listen): Promise<Float32Array | null> {
  if (signal.aborted) return null;
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  // Registering twice on one context throws; the first registration is the one that counts.
  if (!registered.has(ctx)) { await ctx.audioWorklet.addModule(url); registered.add(ctx); }
  URL.revokeObjectURL(url);

  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "frames", { numberOfOutputs: 0 });
  const end = new Endpointer({ frameMs: (FRAME / RATE) * 1000, endMs: short ? 600 : 1100, giveUpMs: 8000, maxMs: 15_000 });
  const kept: Float32Array[] = [];
  let speaking = false;

  try {
    return await new Promise<Float32Array | null>((resolve) => {
      signal.addEventListener("abort", () => resolve(signal.reason === DONE && speaking ? join(kept) : null), { once: true });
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
  lib.Settings.BASE_ASSET_PATH.ONNX_RUNTIME = new URL(BASE, location.href).href;
  const m: Model = new lib.MoonshineModel("model/tiny");
  await m.loadModel();
  // The first run compiles; do it on silence so the first real answer is quick.
  await m.generate(new Float32Array(RATE));
  return m;
}

/** Pulls the files into the browser cache first, so the wait can be shown honestly. */
async function download(onProgress: (fraction: number) => void) {
  const got = FILES.map(() => 0), size = FILES.map(() => 0);
  await Promise.all(FILES.map(async (f, i) => {
    const r = await fetch(BASE + f);
    if (!r.ok || !r.body) throw new Error(`could not load ${f}`);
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
