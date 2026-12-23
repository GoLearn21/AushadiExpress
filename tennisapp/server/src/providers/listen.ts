import type { Listener } from "../providers.js";
import { PATIENCE_MS, type Fetch } from "./http.js";

/** The model reads about 200 tokens of hints; names run to about three letters a token. */
const HINT_LETTERS = 600;

/** Any host that speaks the usual /audio/transcriptions. Throws when it can't, so the next one is tried. */
export function transcriber(fetch: Fetch, t: { name: string; url: string; key: string; model: string }): Listener {
  return {
    name: t.name,
    async hear(audio, type, hints, signal) {
      const form = new FormData();
      let prompt = "";
      for (const h of hints) { const more = prompt ? `${prompt}, ${h}` : h; if (more.length > HINT_LETTERS) break; prompt = more; }
      // Hosts tell the format from the file's name, and ours is always WAV.
      form.set("file", new Blob([new Uint8Array(audio)], { type }), "speech.wav");
      for (const [k, v] of Object.entries({ model: t.model, language: "en", temperature: "0", response_format: "json", ...(prompt && { prompt }) })) form.set(k, v);
      const res = await fetch(`${t.url.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${t.key}` }, body: form, signal: AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]) });
      if (!res.ok) throw new Error(`${t.name} ${res.status}`);
      const { text } = await res.json() as { text?: unknown };
      if (typeof text !== "string") throw new Error(`${t.name} sent no text`);
      return { text: text.trim() };
    },
  };
}
