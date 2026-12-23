# 23. The open-source mouth: text-to-speech at $0

**Date:** 2026-12-22. **Extends:** `11-realtime-voice-stack.md`, `21-driving-and-hands-free.md`, `.scratch/rally-phase1/spec.md`.
**Grades:** [P] I opened the source. [S] search excerpt or third party. [D] my arithmetic or inference. Not legal advice. I cannot hear audio and ran no benchmark: every speed and quality figure is somebody else's. **Checked by a second reader the same day; corrections are folded in and listed under Verification.**

## Verdict

1. **Default voice: Phonon 31M** (Gradium). Weights and voices are Apache 2.0 and the runtime is MIT or Apache. It runs in Safari on an iPhone 17 Pro, the only iPhone anyone has published numbers for.
2. **Do not synthesise live by default. Play files.** Rally speaks from fixed templates, so render each sentence once and serve it as a clip. Cost per play is bandwidth. Fixed lines can be rendered at build time. Sentences with a name, court or time in them can only be rendered once the server knows the values.
3. **Keep the same model as the live fallback**, so the voice never changes mid-conversation. The phone's built-in voice is the emergency exit only.
4. **Kokoro, the usual advice, is the wrong default for iPhone web.** On the phone's GPU it crashes the page. On the CPU it loads, but no speed on an iPhone was found, and it ranks lower than Phonon.
5. **ElevenLabs later is a re-render, not a rewrite.** 300 phrases use about $1 to $2 of credit, but the smallest commercial bill is one month of Starter, $6.

## Where this contradicts the corpus

| Memo 11 says | Evidence now |
|---|---|
| Considers only paid, hosted speech | Free models now speak faster than real time inside iPhone Safari (below) |
| The view that pipelines are cheaper "is therefore wrong" | Not for Rally's mouth. The spec makes services return typed Claims (template, parameters, tier), so every *template* is known in advance. The *values* are not: an offer names a person, a gap in level, a travel time, a slot and a court. The TTS part of a pipeline still falls to about $0 [D], through caching rather than advance knowledge. Memo 11's comparison still holds for free-form talk using paid parts |
| Speech-to-speech is the pilot default | Not needed for *speaking*. Listening and intent are other streams |

Still standing from memo 11: echo cancellation, turn detection as the main delay, and a button instead of a wake word.

## The shortlist

"Rank" is the [Artificial Analysis](https://artificialanalysis.ai/text-to-speech/leaderboard) blind-vote board, opened today, 113 models [P]. For scale, ElevenLabs v4 Turbo is rank 2 at Elo 1346.

| Model | Code / weights | Voice or training limits | Size | Speed | Rank (Elo) | Package | Use? |
|---|---|---|---|---|---|---|---|
| [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) | [MIT or Apache](https://github.com/gradium-ai/xn-ptts) / Apache 2.0 [P] | [42 English voices](https://huggingface.co/gradium/phonon-voices), Apache. Training consent: not found | 64.5 MB | iPhone 17 Pro Safari: [6x on CPU (3 threads), 13x on GPU](https://github.com/blixt/phonon/blob/main/phonon-31m/BENCHMARKS.md) [P] | 52 (1105) | npm `phonon-tts`, PyPI `ptts` | **Default** |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache / Apache [P] | Permissive data, some synthetic. Phonemizer is [GPL-derived](https://github.com/espeak-ng/espeak-ng/blob/master/COPYING) | [86-326 MB](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | Mac Chrome, CPU: [1.4x (q8), 2.5x (fp32)](https://github.com/fusor-rs/phonon-wasm/blob/main/benchmarks.md) [P, D]. Mac Chrome, GPU: [14x](https://github.com/blixt/phonon/blob/main/phonon-31m/BENCHMARKS.md) [P] | 75 (1060) | npm `kokoro-js`, PyPI `kokoro` | Offline backup |
| [KittenTTS 2 Mini](https://huggingface.co/KittenML/kitten-tts-2-mini) | [Apache](https://github.com/KittenML/KittenTTS) / Apache [P] | 11 English voices; Spanish too | 47.5-82.7 MB | Phone: not found | Not listed | PyPI `kittenml` | Spanish candidate |
| [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) | MIT / [CC BY 4.0](https://huggingface.co/kyutai/pocket-tts), gated [P] | [Voices vary](https://huggingface.co/kyutai/tts-voices): `cosette` and `jean` are non-commercial | 100M params | ~6x, MacBook M4 | Not listed | PyPI `pocket-tts` | Phonon is simpler |
| [Ming-3.0-tts 0.5B](https://huggingface.co/inclusionAI/Ming-3.0-tts-0.5B) | MIT [P] | Built-in US and UK voices | 0.5B | NVIDIA GPU | 31 (1174) | [GitHub](https://github.com/inclusionAI/Ming-3.0-tts) | Offline upgrade |

### Traps and rejects

| Model | Why not |
|---|---|
| Phonon 4.5M, 6.8M, 13M and every 40M | Smaller or multilingual, but [CC BY-NC 4.0](https://github.com/gradium-ai/xn-ptts#license) [P]. Only 31M is commercial |
| KittenTTS 2 (the 1.7B model) | [Stellon Labs Community License](https://huggingface.co/KittenML/kitten-tts-2/blob/main/LICENSE.md): under $1M revenue and funding, registration, "Powered by KittenML" shown, revocable [P]. The Mini, Nano and Pico cards say Apache |
| Piper | The MIT repo is archived. Its successor is [GPL-3.0](https://github.com/OHF-Voice/piper1-gpl). Voices are separate: the popular `lessac` voice derives from a [research-only corpus](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md); a [cleared list](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) exists [P]. Many voices were retrained in late 2026 under the same names, so an old copy may not qualify |
| Supertonic 3 | [OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE) bars uses that discriminate against or harm people "based on online or offline social behavior" [P]. The clause governs what the voice model is used for, not the whole app, so this is caution rather than a clear breach. Free alternatives exist, so there is no reason to test it [D] |
| Chatterbox, Turbo | [MIT](https://github.com/resemble-ai/chatterbox), but the repo is now an unsupported archive, and Turbo needs a reference clip whose voice you own [P]. Chatterbox: rank 93 (1021). Turbo: not listed |
| NeuTTS | The [licence dated today](https://github.com/neuphonic/neutts/blob/main/LICENSE) ties commercial use to under $1M revenue [P]. The older Air card still says Apache |
| Qwen3-TTS | [Apache](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice), but rank 102 (928) and GPU-class [P] |
| Orpheus 3B, Sesame CSM-1B | [Orpheus](https://github.com/canopyai/Orpheus-TTS) is built on Llama 3B and needs a GPU. [CSM](https://huggingface.co/sesame/csm-1b) is a base model with no fine-tuned voice. Neither is listed [P] |
| ZONOS3-Mini | [Apache, browser GPU](https://www.zyphra.com/our-work/zonos3-mini), but 800M parameters and no independent rank [P] |
| Fish Drama 3, Breeze TTS 2, Reverb | Best-sounding open weights (ranks 12 and 18), but [revenue-capped](https://huggingface.co/fishaudio/drama-3), [non-commercial](https://huggingface.co/BreezeBlue/Breeze-TTS-2) and [non-commercial](https://huggingface.co/software-mansion/Reverb-TTS) [P] |

The pattern: "open" now often means free below a revenue line. For a business meant to grow, choose Apache or MIT for code, weights *and* voice.

## Is Phonon good enough?

- **Quality is respectable, not premium.** Its 1105 sits beside OpenAI TTS-1 HD (1109) and above ElevenLabs Flash v2.5 (1074) on the [same board](https://artificialanalysis.ai/text-to-speech/leaderboard) [P]. It trails ElevenLabs v4 Turbo by 241 points [D]. If the board uses the standard Elo formula, listeners would pick v4 Turbo about 80% of the time [D]. The interval on Phonon's score is 1093 to 1117, which puts it anywhere from rank 47 to 57.
- **Gradium's own test** (468 raters) puts it at 2098 against Kokoro's 2043, with a hard-text word error rate of [1.5% against 3.5%](https://huggingface.co/gradium/phonon-31m-en) [P, vendor].
- **iPhone 17 Pro, Safari 27.2.** With the model already loaded, `phonon-tts` began speaking in 31 ms on CPU and 44 ms on GPU. On a fresh page with the files cached it took about 0.55 s [P]. The CPU figure used three threads. In 5 of 21 runs the extra threads failed with "Out of memory" and it fell back to one. The test used `phonon-tts` 0.6.0 (0.10.0 is out) and its author maintains a rival runtime.
- **Kokoro on an iPhone GPU is unreliable.** In the same test it [did not finish](https://github.com/blixt/phonon/blob/main/phonon-31m/BENCHMARKS.md): one first visit and one cold run worked, then Safari closed the tab or the page stopped [P]. A separate report on an [iPhone 13 Pro, iOS 26.4](https://github.com/open-webui/open-webui/issues/31830), shows Open WebUI's Kokoro reloading the page with WebGPU on and loading with it off [P]. That is Open WebUI choosing the GPU automatically. An app that calls `kokoro-js` itself can [ask for the CPU](https://github.com/hexgrad/kokoro/blob/main/kokoro.js/README.md) without touching any phone setting [P].
- **First visit is slow.** The same test took [11 to 12 seconds](https://github.com/blixt/phonon/blob/main/phonon-31m/BENCHMARKS.md) to first audio at 50 Mbit/s, because the model must download [P]. The rival [blixt/phonon](https://github.com/blixt/phonon) runtime (Apache 2.0, same model) took 7.3 seconds, and its download is now 39.7 MB [P]. Either is too slow for an opening experience [D].
- **Premium matters less in the car.** Memo 21 cites an AAA study finding no significant workload difference between natural and synthetic voices. Inviting tone is a brand question, and only listeners can settle it.

## The free OS voice (`speechSynthesis`)

Good as an emergency exit, bad as the face of the product.

- iOS ignores `speak()` until a first call inside a tap. It [returns silently](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/speech/SpeechSynthesis.cpp), with no error [P]. One call inside a tap unlocks it for that page. The rule follows the page's audio-autoplay setting, so a native shell may differ.
- Web pages see [only pre-installed voices](https://developer.apple.com/forums/thread/723503), not the better downloadable ones [P, Apple reply, Jan 2023].
- One device report says the mute switch [silences it while recorded audio plays](https://github.com/freeappstore-online/language/issues/23) [S].
- Speech [stops when the page is backgrounded](https://www.trydeputize.com/blog/build-notes/speechsynthesis-crash-course) [S].
- The voice differs per phone, so Rally would have no voice of its own [D].

## Rendering and caching plan

**Key:** hash of model version, voice, seed, speed, text-normaliser version and exact text. Phonon gives [the same audio for the same text, voice, temperature and seed](https://github.com/gradium-ai/xn-ptts) on the same device [P]. It does not promise the same audio on a different machine, and its GPU output differs from its CPU output. Treat the stored clip as the original, keep it, and do not rely on a different build machine to recreate it exactly.

| Tier | Example (illustrative) | When rendered | Where it lives |
|---|---|---|---|
| A. Fixed | "Say a day that works." | Build time | Precached with the app |
| B. Finite values | "Tuesday at six thirty works for both of you." | Build time, whole sentences | Public static files |
| C. Names and places | "Sam accepted. Court four, Tuesday." | When the server writes the Claim | Private Supabase Storage, signed URL, deleted with the account |
| Miss | Anything unforeseen | On demand, server `ptts` | Then stored as tier C |

Rules:

1. **Render whole sentences.** Splicing a name into a carrier phrase breaks intonation. If combinations explode, rewrite the template into two sentences rather than two halves.
2. **Avoid tiny clips.** Kokoro documents [weakness under 10 to 20 tokens](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) [P]; assume Phonon may share it until tested. Say "Got it, looking now", not "OK".
3. **Make the golden fixtures the render list.** The spec calls for fixtures that map Claim `template + params` to a string, but none exist yet: `fixtures/` holds only the score encoder. Write them, then fail CI when a fixed string has no clip.
4. **Check by machine, then by ear.** Transcribe every clip and compare it with its text. A person approves tiers A and B.
5. **Ship AAC or MP3.** Opus is fully supported on iOS Safari [only from 18.4](https://caniuse.com/opus) [P].
6. **Unlock once.** Reuse one audio element from the opening tap; creating a new one per sentence [fails on iOS](https://github.com/odysseus-dev/odysseus/issues/5517) [S].
7. **Do not trust the browser cache.** Safari storage is [best effort](https://webkit.org/blog/14403/updates-to-storage-policy/) [P]. A lost clip must simply download again.
8. **Version wording and audio together**, or the voice will say yesterday's text.

**Sizing** [D]. Kokoro's card equates 1,000 characters with about a minute. An 80-character sentence is then 4.8 s; at 32 kbps (4 KB/s) that is 19 KB. Three hundred phrases are 5.8 MB, against a 64.5 MB model download. **Three hundred is too low for whole sentences with times in them.** The wording in `domain/src/voice/speech.ts` gives 23 ways to say a day and 48 half-hours, so 1,104 day-and-time phrases before any name or court is added. That is about 21 MB at the same sentence length, still fine on a server but not something to preload. Full offer sentences must be tier C. A hundred players each hearing 100 clips a month is 192 MB, far inside the [250 GB egress on Supabase Pro](https://supabase.com/pricing) [P].

**Live fallback in the browser.** Preload the model only on Wi-Fi, after the first session. Multi-threaded CPU mode needs [cross-origin isolation headers](https://github.com/gradium-ai/xn-ptts) [P], which can block map tiles and third-party images and may disturb Apple or Google sign-in popups [D]. Start with one thread or a server fallback; the 6x iPhone figure is for three threads, and one-thread speed on an iPhone was not found. Host the model files yourself; the default fetches them from Hugging Face.

**Server fallback.** The `ptts` wheel is under 10 MB and needs no PyTorch, so with the 64.5 MB model it fits Vercel's [500 MB Python limit](https://vercel.com/docs/functions/limitations) [P, D]. Speed there is not measured. The only small-CPU figure is Gradium's: [2.3x real time on one Raspberry Pi 5 core](https://github.com/gradium-ai/xn-ptts) [P, vendor].

## The ElevenLabs upgrade

300 phrases x 80 characters = 24,000 characters. At [ElevenLabs' own price](https://elevenlabs.io/pricing/api) of $0.08 per 1,000 characters (v4) that is $1.92, or $0.96 on v4 Turbo at $0.04 [P, D]. That is usage, not the bill. Free accounts [may not be used commercially](https://elevenlabs.io/terms-of-use), so the real floor is one month of [Starter at $6](https://elevenlabs.io/pricing) ($1 for a first month, or $60 a year) [P]. Its 30,000 credits cover one v4 pass of 24,000 characters in the web app but not two. The API page lists 75,000 v4 characters on the same plan. Clips made while subscribed [can be used commercially indefinitely](https://help.elevenlabs.io/hc/en-us/articles/13313564601361-Can-I-publish-the-content-I-generate-on-the-platform), except those from beta services [P], so Rally could pay for one month, render and cancel. So a premium voice for tiers A and B is affordable without a startup grant. The grant matters only if Rally later wants live, free-form speech. One catch: tier C must move at the same time, or players hear two voices.

## What this means for Rally

- **Build the claim player first**: Claim in, clip out. It needs no model on the phone and works identically for web, native and a phone line (memo 21's car channel), where the server simply plays the same clip.
- **Hold a blind listening test before choosing the voice.** Render ten real Rally sentences in three or four Phonon voices, plus Kokoro `af_heart`, Ming-3.0 and one ElevenLabs voice. Ask ten players which they would talk to again. If Ming wins, render offline with it and accept that names need the same model.
- **Say it is synthetic.** Gradium [asks for this](https://huggingface.co/gradium/phonon-31m-en) where it matters [P], and it suits an app built on evidence.
- **Never clone a player or a professional.** Use stock voices.
- **The recorded voice reinforces the evidence rule.** With clips tied to Claims, the mouth cannot say anything the server did not assert. A miss fallback must therefore accept only Claim text, never raw model output.
- **Spanish** is not covered by Phonon 31M. KittenTTS 2 Mini is the Apache candidate, untested. Its Python package pulls in eSpeak, so use it offline rather than shipping it.
- **Save the licence files** for the exact model, voice and runtime commits. NeuTTS's licence was revised today; terms move.

## Unknown

- How any of these sound saying Rally's lines, over road noise or Bluetooth.
- Pronunciation of player surnames and local court names. Tier C is the likeliest place to embarrass the product.
- Speed on a Vercel function, on older iPhones and on mid-range Android: not found in a primary source.
- Phonon's training data and voice-actor consent: not found. Ask Gradium in writing before launch.
- Whether Phonon owes Kyutai attribution. Its card says it "builds on" Pocket TTS and the Mimi codec, whose own weights are [CC BY 4.0](https://huggingface.co/kyutai/mimi) [P]. Gradium does not say whether any of those weights are inside Phonon. Crediting Kyutai costs nothing.
- TTS Arena V2 ranks: not found; the board loaded with no models.
- Whether shipping `kokoro-js` with its eSpeak-derived phonemizer puts GPL duties on the web app. Needs a lawyer; Phonon avoids the question.
- The number of Rally claim templates and values. The 300 above is a placeholder, and the day-and-time wording alone exceeds it.

## Verification

Second reader, 2026-12-22. Each source below was opened again. Leaderboard, ElevenLabs, npm and issue pages were read through a fetch service, in copies dated 8 to 22 December 2026.

| ID | Claim | Outcome |
|---|---|---|
| M1 | Phonon 31M is free for commercial use | **Confirmed.** Model card, its Apache `LICENSE` file, and both runtime licence files. The separate voice catalogue states Apache 2.0 in its card header only; it has no licence file |
| M2 | Only the 31M size is commercial | **Confirmed** in Gradium's own runtime README. 6.8M was missing from the table and is added. The other models' cards are gated and were not opened |
| M3 | iPhone 17 Pro speeds; Kokoro did not finish | **Corrected.** The numbers match. They are warm figures, the CPU one used three threads, and threads failed in 5 of 21 runs. Kokoro finished twice before it began to fail |
| M4 | Kokoro.js reloads the page on iPhone by default | **Corrected.** The report is accurate but describes Open WebUI, which picks the GPU itself. `kokoro-js` can be told to use the CPU. The issue was closed on 30 November as not a bug |
| M5 | 11 to 12 s to first audio on a first visit | **Confirmed** for `phonon-tts` 0.6.0. A rival runtime took 7.3 s |
| M6 | Rank 52 of 113, Elo 1105 | **Confirmed**, with every comparison score. The rank range is 47 to 57 |
| M8 | Words are known before they are spoken | **Corrected.** The spec does require typed Claims (lines 312 to 315) and claim fixtures (lines 48 to 49). Only templates are known in advance, and no claim fixture exists yet |
| M9 | 300 phrases weigh 5.8 MB | **Confirmed** arithmetic: 80 / 1,000 x 60 = 4.8 s; x 4 KB = 19.2 KB; x 300 = 5.76 MB. The 300 is too low |
| M10 | Re-rendering costs $1.92 or $0.96 | **Corrected.** Right as usage, and ElevenLabs' own price page agrees. The bill is at least one month of Starter |
| M11 | Starter, $6, is the cheapest commercial plan | **Confirmed.** Also $1 for a first month and $60 a year |
| M12 | Piper is GPL-3.0; `lessac` is research-only | **Confirmed.** Late-2026 retraining is added |
| M13 | Supertonic 3's licence is a poor fit | **Confirmed** as a quotation. The conclusion is a judgement and is now worded as one |
| M16 | iOS ignores `speak()` until a tap | **Confirmed** in WebKit's current source |
| M19 | Same inputs give the same audio | **Corrected.** True on one device only. "Clips are reproducible" went too far |

Also confirmed: Vercel's 500 MB Python limit and Supabase Pro's 250 GB egress. **Not rechecked:** the other rejected models, the [S] items, the Apple forum reply, Opus support and Safari storage.
