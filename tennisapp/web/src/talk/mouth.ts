/**
 * Speaking. The sentence is always one the server computed (domain/voice/speech.ts), so production
 * plays pre-rendered clips from an open model (research/23). The phone's own voice stands in here.
 */
export type Mouth = {
  /** Call from the opening tap, or phones stay silent. */
  unlock(): void;
  /** Resolves when finished or interrupted. Never rejects: the words are on screen too. */
  say(text: string, signal: AbortSignal): Promise<void>;
  /** Two soft notes, so someone not looking knows the microphone opened or closed. */
  chime(kind: "open" | "close"): void;
};

export function deviceVoice(): Mouth {
  let ctx: AudioContext | null = null;
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  // Some browsers list their voices late, and only once asked.
  const voices = !synth || synth.getVoices().length ? Promise.resolve() : new Promise<void>((done) => {
    synth.addEventListener("voiceschanged", () => done(), { once: true }); setTimeout(done, 1500);
  });

  return {
    unlock() {
      ctx ??= new AudioContext();
      void ctx.resume();
    },

    async say(text, signal) {
      await voices;
      if (!synth || synth.getVoices().length === 0 || signal.aborted) return;
      return new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "en-US"; u.rate = 1.05;
        // Some phones never report the end; never leave the person waiting on one that doesn't.
        const timer = setTimeout(finish, 1500 + text.length * 90);
        function finish() { clearTimeout(timer); signal.removeEventListener("abort", stop); resolve(); }
        function stop() { synth!.cancel(); finish(); }
        signal.addEventListener("abort", stop, { once: true });
        u.onend = finish; u.onerror = finish;
        synth.cancel(); synth.speak(u);
      });
    },

    chime(kind) {
      if (!ctx) return;
      const notes = kind === "open" ? [523, 784] : [784, 523];
      notes.forEach((hz, i) => {
        const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + i * 0.09;
        o.frequency.value = hz;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.18);
      });
    },
  };
}
