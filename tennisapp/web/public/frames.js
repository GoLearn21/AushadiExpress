// Hands the microphone to the page in small, even pieces. Runs on the browser's audio thread.
const FRAME = 512; // the same as in src/talk/ears.ts
registerProcessor("frames", class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(FRAME); this.n = 0; }
  process([input]) {
    const c = input[0];
    if (c) for (const x of c) { this.b[this.n++] = x; if (this.n === FRAME) { this.port.postMessage(this.b.slice()); this.n = 0; } }
    return true;
  }
});
