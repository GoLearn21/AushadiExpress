# Research Stream 22 — Open-source ears

**Date:** 2026-12-22. **Extends:** `11-realtime-voice-stack.md` (paid vendors only) and `21-driving-and-hands-free.md`.
**Scope:** speech-to-text, voice activity detection (VAD), end-of-turn detection, name recognition.
**Grades:** [P] I opened the source. [S] search excerpt or third party. [D] my arithmetic, shown. Load-bearing claims were re-checked the same day; see [Verification](#10-verification). **I ran no model:** the model hosts were unreachable from here.

## 1. Verdict

| Role | Pick | Cost |
|---|---|---|
| **Default** | **Moonshine Small Streaming (English)** in the browser, via `@moonshine-ai/moonshine-wasm` 0.1.6. MIT, streaming, name biasing, VAD included | $0 per minute; ~142 MB model plus a ~6 MB engine, downloaded once |
| **Fallback** | **Whisper large-v3-turbo on Groq's free plan**, one finished utterance at a time through a Vercel route. MIT weights, someone else's server | $0 up to 2,000 requests/day, and probably ~720 short turns in any one hour (section 4) |
| **Last resort** | Typing, or the phone keyboard's own dictation | $0 |

Three warnings before anyone builds:

1. **I found no published Moonshine browser numbers for an iPhone.** Test that first; everything else depends on it. A different open model, Cohere Nano, [has run live in Mobile Safari](https://simonwillison.net/2026/Dec/8/earshot/) [P, one user's report], so the idea is possible. Its author's [first build was killed on an iPhone 15 Pro](https://robert.wittams.com/posts/earshot) for using too much memory.
2. **Do not promise driving accuracy.** In the one far-field noise test I found, the four well-known open models scored 41-51% word error (section 4). Moonshine was not in it.
3. **Names will be misheard.** Match them against a short list of nearby players and ask. Never book on a guess.

## 2. Speech-to-text compared

WERs come from different test mixes. Compare within a source, not down the column.

| Model | Weights licence (all allow commercial use) | Size | Streams | English WER | Languages | Phone browser? |
|---|---|---|---|---|---|---|
| [Moonshine Medium / **Small** / Tiny Streaming](https://github.com/moonshine-ai/moonshine/blob/main/docs/models/available-models.md) [P] | [MIT](https://github.com/moonshine-ai/moonshine/blob/main/LICENSE) | 245M / 123M / 34M params; ~269 / ~142 / ~45 MB [D1] | Yes | 6.65 / 7.84 / 12.00% | English; separate Spanish, German and others | **Yes, WASM** |
| Moonshine Base / Tiny, older non-streaming (same page) [P] | MIT (English) | 58M / 26M | No | 10.07 / 12.66% | English | Yes; superseded |
| [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano), Dec 2026 [P] | Apache-2.0 | 450M; [~371 MB](https://huggingface.co/onnx-community/cohere-transcribe-2.0-nano-ONNX) [D2] | No | 5.77% | 14 | **Yes, in one demo:** [Earshot](https://github.com/rjwittams/earshot) (Apache-2.0, 286 MB, WebGPU) ran on an iPhone, Dec 2026 [P] |
| [Nemotron Speech Streaming EN](https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b), Mar 2026 [P] | NVIDIA Open Model License | 600M; ~1 GB RAM on CPU [S] | Yes, 80-1,120 ms | 6.93% at 1.12 s; 8.43% at 80 ms | English | No; small CPU server |
| [Nemotron 3.5 ASR Streaming](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b), Jun 2026 [P] | [OpenMDW-1.1](https://openmdw.ai/license/1-1/) | 600M; int4 port ~788 MB [D] | Yes | 7.91% (FLEURS) | 40 locales | Risky on iPhone; untested (section 3) |
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) [P] | CC-BY-4.0 (credit NVIDIA) | 627M | No | [6.95%](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) | 25 European | Desktop WebGPU (`parakeet.js`) |
| [Canary 1B v2](https://huggingface.co/nvidia/canary-1b-v2) [P] | CC-BY-4.0 | 979M | No | [9.0%](https://udgamlabs.com/blog/hush-bench) [S] | 25 European | No |
| [Voxtral Mini 4B Realtime](https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602) [P] | Apache-2.0 | 4B | Yes, 80-2,400 ms | 4.90% at 480 ms (FLEURS) | 13 | No; ~16 GB GPU |
| [Kyutai STT 1B](https://huggingface.co/kyutai/stt-1b-en_fr) [P] / 2.6B | CC-BY-4.0 | 1B / 2.6B | Yes, 0.5 / 2.5 s delay | [12.26 / 8.11%](https://arxiv.org/abs/2602.11298) [S] | en+fr / en | No; GPU |
| [Whisper large-v3-turbo](https://huggingface.co/openai/whisper-large-v3-turbo) [P] | MIT | 809M | No, 30 s window | [7.30%](https://huggingface.co/distil-whisper/distil-large-v3.5) out-of-domain | 99 | Too big |
| [Distil-Whisper large-v3.5](https://huggingface.co/distil-whisper/distil-large-v3.5) [P] | MIT | 756M | No | 7.08%, same test | English | Too big |
| [Whisper base](https://huggingface.co/openai/whisper-base) [P] | Apache-2.0 | 73M; ~77 MB int8 [D3] | No | [9.7%](https://huggingface.co/sahilmahendrakar/Earlybird-29M) [S] | 99 | Yes, via transformers.js |

- **[D1]** The vendor's WERs are for the full-precision models; the shipped 8-bit files score slightly worse ([Small 2.61% against 2.55%, Tiny 4.83% against 4.52%](https://github.com/moonshine-ai/moonshine/blob/main/docs/models/accuracy.md) on clean speech). Sizes: sum of files in the [model metadata](https://github.com/moonshine-ai/moonshine/blob/main/core/moonshine-model-file-metadata.generated.cpp) minus the word-timestamp decoder Rally does not need: Small 224.4 − 81.9 = 142.5; Tiny 78.1 − 32.7 = 45.4; Medium 416.3 − 147.0 = 269.3. The library skips that decoder by default. Add the WASM engine itself: 13.2 MB, about 6.4 MB gzipped. Its built-in voices are a further download. **[D2]** 290.2 + 80.7. **[D3]** 23.2 + 53.7.
- **Sherpa-ONNX** (Apache-2.0) is a runtime, not a model: speech-to-text, VAD, wake word and TTS on iOS, Android, Node and WASM. Keep it for a native shell.
- **Watch:** Cohere Nano beats Whisper large-v3 (5.77% vs 8.24% on the [same table](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) [P]) at about a quarter of the parameters. It is an offline model, but [Earshot](https://github.com/rjwittams/earshot) makes it feel live by re-transcribing every 0.3 s, and it needs WebGPU to be fast. **Add it to the kill test as the second candidate.** No iPhone speed or accuracy figures were found.

**Packages** (registry pages opened today [P]). npm: `@moonshine-ai/moonshine-wasm` 0.1.6, `@huggingface/transformers` 4.3.2, `sherpa-onnx` and `sherpa-onnx-node` 2.0.4, `@ricky0123/vad-web` 0.0.31, `onnxruntime-web` 1.31.1, `parakeet.js` 1.4.4. PyPI: `moonshine-voice` 0.1.6, `silero-vad` 6.3, `pipecat-ai` 1.19.0, `livekit-plugins-turn-detector` 1.9.6, `faster-whisper` 1.2.1, `nemo_toolkit` 3.1.0, `moshi` 0.2.13 (Kyutai), `vllm` 0.35.0 (Voxtral). `@moonshine-ai/moonshine-js` 0.1.29 is the **old** package (July 2025); do not install it.

## 3. Why Moonshine is the default

- **It is a finished browser kit.** The [WASM README](https://github.com/moonshine-ai/moonshine/blob/main/language-bindings/wasm/README.md) [P] documents a microphone transcriber with Silero VAD built in, a dialogue helper (ask / confirm / choose) and text-to-speech. Models can be self-hosted, and "No audio ever leaves the device". Check the [separate TTS voice licences](https://github.com/moonshine-ai/moonshine/blob/main/core/moonshine-tts/data/README.md) before using its voices.
- **Its last step is fast on phones, natively.** Small needs [234 ms on a Pixel 10a and 95 ms on an A16 iPad](https://github.com/moonshine-ai/moonshine/blob/main/docs/moonshine-vs-whisper.md) [P, vendor]. That clock starts when [the library decides the player has stopped](https://github.com/moonshine-ai/moonshine/blob/main/docs/using/benchmarks.md), **not when the player actually stops**. The silence wait comes on top (section 5). An [independent test](https://github.com/davamix/ondevice-streaming-asr-bench/blob/main/summaries/phase-2-arm-b.md) on a 2021 Snapdragon 870 phone found 442 ms from the end of the clip on noisy speech (144 ms on clean), 605 MB peak memory and 8.92% WER [P, one phone]. First words took 1.2-1.7 s to appear. **Both are native builds. Browser numbers: not found.**

What will bite, and the counter:

| Trap | Counter |
|---|---|
| The English default is Medium | Set `modelArch` to Small Streaming; Tiny on weak phones |
| The stock build needs [COOP and COEP `require-corp` headers](https://github.com/moonshine-ai/moonshine/blob/main/language-bindings/wasm/README.md) [P]. Safari [lacks the gentler `credentialless` mode](https://github.com/mdn/browser-compat-data/blob/main/http/headers/Cross-Origin-Embedder-Policy.json) [P], so third-party maps and avatars can break | Isolate the voice screen on its own route, or compile the single-thread build (not in the npm package; its speed is unpublished) |
| The built-in "line finished" event fires after roughly a quarter-second pause: the VAD averages 0.5 s and trips at 0.5 ([options](https://github.com/moonshine-ai/moonshine/blob/main/docs/api/options.md)) [D] | Do not treat a finished line as a finished request; join lines until the end-of-turn rule fires (section 5) |
| [Very quiet speech can return nothing, with no error](https://github.com/davamix/ondevice-streaming-asr-bench/blob/main/summaries/phase-2-arm-b.md) (27% WER on Small, on clips about 40 dB quieter than the rest) [P] | Turn on `autoGainControl`; show a live level; say "I didn't catch that" |
| [Word confidence is hardcoded to 1.0](https://github.com/moonshine-ai/moonshine/issues/230) [P] | Never trigger "did you mean?" from it; use name-match distance (section 6) |
| [A failed cache write can fail the load](https://github.com/moonshine-ai/moonshine/issues/250) [P] | Catch it and switch to the fallback |

**iPhone limits.** On an iPhone 16 Pro Max, iOS killed a page at [2,048 MB](https://github.com/huggingface/transformers.js/issues/1827) [P, one developer]. A 760 MB model file died on first download because that library held it in memory twice. This is **not a hard size limit**: the same developer later ran a 1.09 GB model by streaming it to disk storage. The [Nemotron port](https://huggingface.co/onnx-community/nemotron-3.5-asr-streaming-0.6b-onnx-int4) (~788 MB, largest file 690 MB) is therefore risky, not impossible.

**Do not assume Small is safe either.** Moonshine's browser build loads everything [purely in memory](https://github.com/moonshine-ai/moonshine/blob/main/language-bindings/wasm/README.md). Earshot's tab was killed on an iPhone 15 Pro when its WebAssembly memory reached [about 450 MB](https://github.com/rjwittams/earshot) [P], and Small peaked at 605 MB natively on Android. Small's files are far smaller, but only the kill test settles it.

**Do not rely on the browser's built-in speech recognition on iPhone.** On iOS 27 it usually [works once per tab, then hears silence](https://bugs.webkit.org/show_bug.cgi?id=326069); one tester got results in 18 of 76 sessions [P]. It worked on iOS 26. A [fix was merged into WebKit on 14 December 2026](https://github.com/WebKit/WebKit/pull/84786) [P]; which iOS release will carry it: not found. Re-test when it ships, because this would be a free, no-download option. Keyboard dictation still works. Chrome on Android has [no on-device mode or phrase hints](https://github.com/mdn/browser-compat-data/blob/main/api/SpeechRecognition.json) [P].

## 4. The fallback, and noise

[Groq's free plan](https://console.groq.com/docs/rate-limits) allows 20 requests a minute, 2,000 a day, **7,200 audio-seconds an hour** and 28,800 a day, shared across all users [P]. [Requests bill at a 10 s minimum](https://console.groq.com/docs/speech-to-text), so if the quota counts the same way (Groq does not say), the daily audio allows 28,800 ÷ 10 = 2,880 turns and the 2,000-request cap binds first. **The hourly cap bites sooner:** 7,200 ÷ 10 = 720 turns an hour, or 12 a minute [D]. A busy Saturday morning could hit it. Paid turbo is $0.04/hour, or $0.04 × 10 ÷ 3,600 = **$0.00011 per short turn** [D]. It takes up to 224 tokens of name hints.

- **Audio leaves the phone**, so Groq must be a disclosed processor. By default it keeps no audio or text, except logs for faults or suspected abuse, held [up to 30 days; zero retention can be switched on](https://console.groq.com/docs/your-data) [P]. Switch it on.
- **The contract allows it.** The [Services Agreement](https://console.groq.com/docs/legal/services-agreement) lets you build Groq into your own app for end users, and bars Groq from training on your inputs without permission [P]. I read excerpts, not the whole contract, and saw nothing limiting the free plan to non-commercial use. Read it in full before launch.
- **Never send Whisper audio with no speech in it.** On 659 clips of silence, noise and music it [invented words on 71% (large-v3) and 58% (turbo)](https://udgamlabs.com/blog/hush-bench) [P]. Turbo ranged from 58% to 87% depending on the software running it; Groq's own version was not tested. Silero VAD in front cut every model to 1.8% or less.
- **Without a third party:** `moonshine-voice` or `sherpa-onnx-node` plus Small fits Vercel's [250 MB bundle limit](https://vercel.com/docs/functions/limitations) on paper [D]. Cold start is untested.

**Noise.** In [AirCaps' far-field test](https://aircaps.ai/research/a5s-small-v2-streaming-state-of-the-art-streaming-stt-for-noisy-far-field-audio) (September 2026), Nemotron scored 41.5% WER, streaming Whisper 50.4%, Voxtral 50.5% and Kyutai 51.4%; the vendor's own model did best at 26.3% [S]. Moonshine was not among the results I saw. These are distant, noisy meeting recordings; a phone held close is easier.

## 5. Knowing when the player has finished

| Detector | Licence | Size | False cutoffs at 600 ms silence | Wait needed for ≤5% false cutoffs |
|---|---|---|---|---|
| Silence timer (VAD only) | — | — | 33.4% | 1,600 ms |
| [Pipecat Smart Turn v3.2](https://github.com/pipecat-ai/smart-turn) | BSD-2 | 8.7 MB | 22.9% | 1,384 ms |
| [p99lab turn-1-mini](https://huggingface.co/p99lab/turn-1-mini) | Apache-2.0 | [6.2 MB](https://huggingface.co/p99lab/turn-1-mini) | 18.7% | 1,169 ms |
| LiveKit v1.1-mini | [Restricted](https://huggingface.co/livekit/turn-detector/blob/main/LICENSE) | not found | 12.9% | 1,124 ms |
| LiveKit v1.1 | Hosted, closed | — | 7.5% | 810 ms |

Scores: [eot-bench](https://github.com/livekit/eot-bench), English [P]. LiveKit runs it, and LiveKit wins it; turn-1-mini's own card claims better (849 ms).

- **[Silero VAD](https://github.com/snakers4/silero-vad)** (MIT, ~2 MB, under 1 ms per chunk) [P] is the right VAD and already sits inside Moonshine. Skip `vad-web`, which has an [open report of failing on every iPhone browser](https://github.com/ricky0123/vad/issues/227) [P].
- **LiveKit's weights are not open source in the useful sense.** They may be used only "together with the LiveKit Agents framework" [P], which means an always-on server.
- **Start with silence plus a "Done" tap.** Then add turn-1-mini, which saves 1,600 − 1,169 = 431 ms on this benchmark [D]. Neither it nor Smart Turn ships an npm package; running their ONNX files in `onnxruntime-web` is untested.
- **Rally has a shortcut general assistants lack.** Its sentences have slots. If day, time and place are filled, answer sooner; if the last word is "with" or "at", wait. This is my inference, not a measured result.

## 6. Player and court names

Names fail about twice as often as other words: [22.4% entity error against 9.8% overall](https://arxiv.org/html/2601.15397v1) on US English with one large model [P]. Three layers:

1. **Bias the ears.** Moonshine's `setKeyterms` takes a list and can change it mid-stream. For Small with 100 terms, [term errors fell from 9.69% to 5.97% at boost 3](https://github.com/moonshine-ai/moonshine/blob/main/docs/models/domain-customization.md) [P, vendor]: (9.69 − 5.97) ÷ 9.69 = 38% fewer [D]. Other words got slightly worse (4.70% → 4.98%). Keep it to **100 terms or fewer** (this player's contacts, nearby players, local courts), boost 2-3, never above 4. The vendor tested single words read aloud, not full names or accents.
2. **Match by sound, in the database.** Compare what was heard with that same short list using Postgres `fuzzystrmatch` and `pg_trgm`. Published [phonetic retrieval cut name errors by up to 73.6%](https://ieeexplore.ieee.org/document/10888744) [S]. Do not hand an LLM the full player list: in [one study](https://arxiv.org/abs/2506.10779) that raised name errors from 32.3% to 43.4% [S].
3. **Confirm on screen.** One clear match: say the name back. Two close matches: show two faces. No match: ask.

## 7. Where this contradicts the corpus

| Corpus says | Evidence now |
|---|---|
| `11`: pilot on paid `gpt-realtime-2.1-mini`, ~$26-100/month | A free on-device path exists; the browser package first shipped August 2026. It covers the **ears** only; the brain and voice are other streams |
| `11`: Groq Whisper $0.03/hour (already flagged there as a stale 2024 figure) | $0.04/hour for turbo, 10 s minimum, plus a free plan. "Batch, not streaming" is still right |
| `11`: 500-800 ms median reply | Not with open detectors at a 5% false-cutoff budget: 1.1-1.4 s of waiting alone. Design for a tap, or accept more interruptions |
| `11`: echo cancellation effectively requires WebRTC | Browsers offer [`echoCancellation` on the microphone](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/echoCancellation) directly [P]. Quality in a car: untested |
| Phase 1 spec: player-reachable voice is out of scope | The founder now wants it as the main surface. **The spec needs an explicit amendment** |

Still right in `11`: use a button, not a wake word; end-of-turn dominates delay; keep vendors behind an adapter.

## 8. What this means for Rally

1. **Do not pay ElevenLabs, or anyone, for listening in the pilot.**
2. **Spend one day on a kill test before designing further.** Load Moonshine Small and Tiny, plus Earshot, in Safari on a real iPhone and in Chrome on a mid-range Android. Say 30 real requests containing real local names. Record load time, final-text delay, names correct, and crashes. Suggested bar (my judgement): final text within 1 s, no crashes, and the right name in the top two choices 9 times in 10. If iPhone fails, Groq becomes the default for the pilot.
3. **Hide the download.** Offer it on Wi-Fi during onboarding; use the fallback until it finishes. The first tap must never show a progress bar.
4. **An installed web app asks for the microphone again on [every launch](https://bugs.webkit.org/show_bug.cgi?id=327237)** [P, one report, tested on iOS 26.6.2; filed against iOS 27 too, but no iOS 27 result is shown]. A Safari tab stops asking only if the player sets the site's microphone to Allow in Safari's settings. A native shell can remember the choice. So "tap once and talk" on iPhone needs that setting, or the later App Store shell. Bring the shell forward if hands-free is the headline.
5. **One interface, three ears:** `listen(terms) → text`, implemented by Moonshine, Groq and the keyboard. ElevenLabs can become a fourth later without touching the app.
6. **Sell "talk to it courtside or parked"** until a car test says otherwise.

## 9. Unknown

- Moonshine in an iPhone browser: load time, delay, memory, battery, heat. **Not found.**
- Accuracy over car speakerphone or Bluetooth, for any pick here. **Not found.**
- Accuracy on full, multi-word or non-English player names. **Not found.**
- Whether `require-corp` breaks Rally's own map tiles or Supabase images. Not tested.
- Whether Groq's 10-second billing minimum also counts against the free hourly and daily audio limits. Not stated.
- Which iOS release will carry the speech recognition fix.
- Cold start for a self-hosted model in a Vercel Function. Not tested.
- How long Moonshine, a small company, will keep this up. The MIT licence and self-hosted files limit the damage.

## 10. Verification

Second pass, 2026-12-22, trying to refute the load-bearing claims at their sources. Nothing was run on a phone. Groq, WebKit, GitHub issue and blog pages were read as captures dated 12-22 December.

| Claim | Outcome |
|---|---|
| E1 Moonshine licence | **Confirmed** in the LICENSE file. The legacy Community licence is not needed here; it allows commercial use only with registration and under $1M revenue |
| E2 Word error rates | **Confirmed.** Vendor figures for the full-precision models; shipped files are slightly worse |
| E3 Browser package | **Confirmed** in the npm registry and the 0.1.6 package itself. "No audio leaves the device" is the vendor's statement |
| E4 Download size | **Confirmed** by re-adding the file sizes. Engine download (~6 MB) added |
| E5 234 ms / 95 ms | **Corrected.** Numbers right, meaning wrong: they exclude the silence wait |
| E6 Independent phone test | **Confirmed.** Quiet-speech clips were about 40 dB below the rest |
| E7 COOP/COEP headers, Safari | **Confirmed.** The single-thread build is not in the npm package |
| E9 Groq free limits | **Corrected.** The 7,200 audio-seconds-an-hour cap was missing |
| E10 Groq price | **Corrected.** Price and arithmetic right; the hourly cap may bind before the daily one, and `11` had already flagged $0.03 as stale |
| E11 Groq retention | **Confirmed.** Default is no retention except fault and abuse logs |
| E12 Whisper inventing words | **Confirmed,** upgraded to [P]. Clips include noise and music, not only silence |
| E13 iOS speech recognition | **Corrected.** Fault is real but intermittent, and a fix was merged on 14 December |
| E14 Microphone prompt | **Corrected.** One report on iOS 26.6.2; iOS 27 result not shown; Safari remembers only after a settings change |
| E15 iPhone memory | **Corrected.** The 2,048 MB kill is real on one device, but larger models have since run; Small is not proven safe |

Also corrected: Cohere Nano has now run in an iPhone browser, and Groq's terms on training and app use were found. Not re-checked: the rest of the section 2 table, package versions other than Moonshine's, the AirCaps, eot-bench and name-recognition papers. The key-term figures in section 6 were re-checked against the vendor's table and match.
