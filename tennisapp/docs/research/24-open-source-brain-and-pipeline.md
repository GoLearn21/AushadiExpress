# Research Stream 24 — The brain and the pipeline, open-source first

**Date:** 2026-12-22. Extends `11-realtime-voice-stack.md` and `17-vercel-supabase-limits.md`. Ears, mouth, driving and the ElevenLabs grant are streams 22, 23, 21 and 25.
**Grades:** PRIMARY = I opened the source. SECONDARY = search excerpt or third-party report. DERIVED = my arithmetic, shown. Vendor-run tests are labelled. Corrected the same day after an independent check; see [Verification](#verification).

## 1. Verdict

1. **Try the core commands without an LLM first.** This is a design judgement, not a research finding: no source tested a hand-written parser. "Yes", "next", "Thursday after six" and "stop" look simple enough for one. Use a small LLM when the parser is unsure. It fills slots; it never speaks, ranks or decides.
2. **Build a browser-direct, turn-based pipeline.** One HTTPS request per utterance to a Vercel Function. No media server, no socket, no GPU.
3. **Start with gpt-oss-20b on Groq**, because it is fast there, Apache-licensed, and Groq guarantees the output's shape. It is not the cheapest host: DeepInfra sells the same model for about a quarter of the price, more slowly. Make it the second adapter target.
4. **At 10,000 users this costs about $50–98 a month**, against roughly $990–1,830 for OpenAI's realtime mini ($760 if caching were perfect) and $6,400 for ElevenLabs Agents (section 6).
5. **Do not ship** an in-browser LLM on iPhone, a self-hosted GPU, or an open full-duplex model now.

## 2. Does Rally need an LLM?

| Evidence ([arXiv 2608.20371](https://arxiv.org/html/2608.20371), PRIMARY) | Small classifier | LLM (Claude Haiku) |
|---|---|---|
| Flight-booking intents (ATIS) | **95.9%** (RoBERTa) | 84.1% |
| 150 mixed intents (CLINC150) | 89.1% (RoBERTa) | 88.5% |
| Recognising an out-of-scope request | 58.1% (RoBERTa) | **85.6%** |
| Heavy noise, 28.9% word error rate | 80.0% (TF-IDF) | **92.5%** |
| Median latency | 2.4 ms (RoBERTa) | 981 ms |

For a noisy speech front end, the paper recommends a hybrid: fast path first, LLM when confidence is low. That suits Rally, whose intents are finite and whose vague openers ("I fancy a hit") are not.

**But the paper also favours the LLM for a product like Rally at launch.** It calls new schemas with little labelled data the LLM's most consequential advantage. The winning classifiers learned from 4,978 (ATIS) and 15,250 (CLINC150) labelled examples; Rally has none. With five examples per intent, its nearest-neighbour baseline scored only 28.1% and 64.2%. The noise row is also thin: 120 synthetic utterances, where the LLM won on clean speech too (98.3% against 92.5%).

None of these tests used a hand-written grammar or tennis speech, so Rally's own split is **unknown**. Log and label real requests, with consent, from the first day.

A second reason to keep the LLM narrow: in a [3,300-call benchmark](https://arxiv.org/html/2607.27453), the best free-running agent finished only 71.0% of tasks (PRIMARY; synthetic callers, one card-operations scenario, authors employed by the platform's owner). The all-NVIDIA stack finished **43.0%**, the lowest, but **that does not show open LLMs are worse**. The stack swapped speech recognition, LLM and voice together, and 33 of its 300 calls failed because the voice service did not start. Free-running agents are unreliable, open or closed. Filling a form is a narrower job.

## 3. Which model, and where

### In the browser: not on iPhone yet

- On an iPhone 15 Pro, [no usable general LLM was found](https://nearform.com/digital-community/web-ai-runtimes-five-ways-to-run-a-language-model-in-the-browser) (PRIMARY, Oct 2026). The authors call it "one iPhone's results, not every phone's". Two of five runtimes did run tiny models without crashing, but the 135M model produced "nonsense"; Qwen3.5-0.8B squeezed to 418 MB was at the edge of what loaded and "often produced gibberish responses and missed tool calls". The smallest Gemma 4 web build is 2 GB.
- Even [FunctionGemma-270M](https://huggingface.co/onnx-community/functiongemma-270m-it-ONNX) is 425.7 MB in its 4-bit web build (PRIMARY, file listing). Its card reports 58% on phone actions before fine-tuning and 85% after (PRIMARY, vendor). Nobody was found testing it in an iPhone browser.

Revisit for a native app, where the browser's per-tab memory limit does not apply.

### Hosted open models

Price per million tokens, all PRIMARY, Dec 2026 (DeepInfra page dated 16 Nov). "Per session" is DERIVED from section 6's 5,400 tokens in and 900 out.

| Model and host | In / out | Per session | Licence | Schema guaranteed? | Free allowance |
|---|---|---|---|---|---|
| **[gpt-oss-20b, Groq](https://console.groq.com/docs/models)** | $0.17 / $0.36 | $0.00124 | Apache-2.0 | [Yes, `strict: true`](https://console.groq.com/docs/structured-outputs) | [1,000 requests and 200K tokens/day, 8K tokens/min](https://console.groq.com/docs/rate-limits) |
| **[gpt-oss-20b, DeepInfra](https://deepinfra.com/openai/gpt-oss-20b)** | $0.03 / $0.14 | $0.00029 | Apache-2.0 | Documented for `strict: true`; not tested on this model | not checked |
| gpt-oss-20b, [Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/) | $0.20 / $0.30 | $0.00135 | Apache-2.0 | not checked | 10,000 neurons/day |
| [Qwen3.8-27B, Groq](https://console.groq.com/docs/models) (preview) | $0.80 / $4.00 | $0.00792 | not checked | Yes | Same as gpt-oss-20b on Groq |
| [PhoneLLM Mini, Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/) | $0.06 / $0.24 | $0.00054 | [BSD-2 + NVIDIA model licence](https://huggingface.co/pipecat-ai/phonellm-mini-alpha-2) | [No](https://developers.cloudflare.com/workers-ai/features/json-mode/) | 10,000 neurons/day |
| [Granite 4.0 H Micro, Cloudflare](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/) | $0.017 / $0.112 | $0.00019 | Apache-2.0 | No | Same |
| [Gemma 4 26B, Cloudflare](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) | $0.10 / $0.30 | $0.00081 | [Gemma 4 licence](https://ai.google.dev/gemma/docs/gemma_4_license) | No | Same |
| [gpt-oss-120b, Cerebras](https://inference-docs.cerebras.ai/models/openai-oss) | $0.35 / $0.75 | $0.00257 | Apache-2.0 | not checked | [$5 trial, 30 days](https://inference-docs.cerebras.ai/support/rate-limits) |
| *Closed: [gpt-6-luna, OpenAI](https://developers.openai.com/api/docs/pricing)* | $0.10 / $0.50 | $0.00099 | Closed | not checked | not checked |

- **Open is not automatically cheaper.** The closed model costs slightly less than gpt-oss-20b on Groq. The same open weights at DeepInfra cost about 3.4 times less than the closed model. That is what open buys: you can change host.
- **PhoneLLM Mini is not the cheapest option.** Granite on Cloudflare and gpt-oss-20b on DeepInfra both cost less, and DeepInfra also documents a strict schema.
- **What Groq's guarantee covers.** The JSON will match the schema; the values can still be wrong. Every field must be `required`, `additionalProperties` must be false, and strict output cannot be combined with streaming or tool calls.
- **Llama is off the self-serve list at Groq**: [Llama 3.1 8B and 3.3 70B are now "Contact Sales"](https://console.groq.com/docs/models). Hosted models vanish, so keep the adapter.
- **Set reasoning to low.** Artificial Analysis measures gpt-oss-20b on Groq at [1.43 s to its first answer token at low reasoning, against 6.75 s at high](https://artificialanalysis.ai/providers/groq) (PRIMARY, 21 Dec 2026; the model page showed 7.00 s for high a day later). Those averages include long agent workloads, so Rally's short prompts may be quicker. One developer measured a [407 ms median](https://mohammed-usmani.hashnode.dev/reduce-voice-agent-latency-livekit) at low reasoning (PRIMARY, but ten requests from one laptop, timed to the first spoken token).
- **DeepInfra is slower:** 24.89 s at high reasoning, on the same tracker. Its low-reasoning figure was not found.
- **PhoneLLM is promising but alpha.** The larger PhoneLLM 30B scored [72.3% at 331 ms](https://www.pipecat.ai/benchmarks/phonebench-alpha-1), on a benchmark run by its own maker. I found no score for the Mini on Cloudflare.
- **Privacy.** Cloudflare states [zero retention and no training](https://developers.cloudflare.com/workers-ai/platform/data-usage/). Groq does not retain by default but may keep [abuse logs for up to 30 days](https://console.groq.com/docs/your-data) unless you enable Zero Data Retention. Enable it.

**Free allowances (DERIVED,** using section 6's session**).** Groq: 200,000 ÷ 6,300 tokens = **31 sessions a day at worst**. Cached prompt tokens do not count towards the limit, so the real figure can be higher, up to 1,000 requests ÷ 6 turns = 166. The floor covers 100 users (13 a day), not 1,000 (133 a day). The 8K-per-minute cap allows about **7 uncached LLM turns a minute** across everyone, so I would use it for development only. Cloudflare's 10,000 neurons a day buy about 203 sessions on PhoneLLM Mini, 572 on Granite or 81 on gpt-oss-20b.

## 4. Orchestration

| Option | What it needs | Verdict |
|---|---|---|
| **Browser-direct pipeline** | A Vercel Function | **Build this** |
| [Pipecat](https://github.com/pipecat-ai/pipecat) (BSD-2) | A running Python process; [Pipecat Cloud](https://www.daily.co/pricing/pipecat-cloud/) is $0.01/min | First upgrade if interruption handling fails |
| [LiveKit Agents](https://github.com/livekit/agents) (Apache-2.0; its turn-detection models carry a separate licence) | A LiveKit server plus a worker; [Cloud](https://livekit.com/pricing) has 1,000 free agent minutes, then $50/mo | Equal alternative; Node.js support |
| OpenAI realtime, browser-direct | A short-lived token | Benchmark only |

With identical models, Pipecat finished 71.0% and LiveKit 70.3% ([same benchmark](https://arxiv.org/html/2607.27453)). The authors say this "does not establish equivalent orchestration quality" either, so **choose on operations, not quality**.

**Open full-duplex models: reject for now.**

| Model | Blocking fact |
|---|---|
| [Moshi](https://huggingface.co/kyutai/moshiko-pytorch-bf16) | Card says it "cannot access tools"; research use (PRIMARY) |
| [NemotronLabs VoiceChat 11B](https://huggingface.co/nvidia/NVIDIA-NemotronLabs-VoiceChat-11B) | Calls tools, but **argument accuracy is 42.2%**, and 33% of tasks pass first time (PRIMARY, vendor card) |
| [PersonaPlex 7B](https://huggingface.co/nvidia/personaplex-7b-v1) | No tool calling listed; tested on an 80 GB A100 (SECONDARY, card gated) |
| [Unmute](https://kyutai-labs-unmute.mintlify.app/requirements) | A pipeline, not full-duplex: 16 GB GPU. Four callers per *backend process*, a Python limit, not a GPU limit (SECONDARY) |
| Ultravox v0.7, Qwen3-Omni | Ultravox outputs text, so it still needs a voice. Both need a large GPU |

A wrong argument means the wrong day or the wrong person. **This is not only an open-model problem.** On [the same benchmark](https://arxiv.org/abs/2604.04847) the best closed model reached 68.0% argument accuracy, and a Whisper-to-GPT-4o pipeline 56.2% (PRIMARY). So Rally's pipeline is not safe by design either: it must show the day, person and time and wait for a yes. Full-duplex models also generate speech, which breaks Rally's rule that it speaks only server-computed Claims.

## 5. What works on Vercel plus Supabase

| Pattern | Works? | Note |
|---|---|---|
| One HTTPS request per utterance | **Yes** | Audio or transcript in, Claims JSON out |
| Browser connects straight to a realtime provider | Yes | [AI Gateway issues short-lived tokens](https://vercel.com/docs/ai-gateway/modalities/realtime); 25-minute session cap |
| WebSocket on a Vercel Function | Yes, new | [Generally available since 2026-10-20](https://vercel.com/changelog/websocket-support-is-now-generally-available); [closes at the function's maximum duration](https://vercel.com/docs/functions/websockets): 300 s on Hobby, 800 s on Pro, 1,800 s in beta |
| Voice worker on Vercel Daemons | Untested | [Always-on, public beta](https://vercel.com/docs/daemons), but [no inbound HTTP or TCP](https://vercel.com/docs/daemons/limits). A LiveKit worker dials out, so it might fit: 2 GB × 730 h × [$0.0212](https://vercel.com/pricing) = $31/mo plus CPU (DERIVED) |
| Inference in Supabase Edge Functions | No | [2 s CPU, 256 MB](https://supabase.com/docs/guides/functions/limits); fine as a relay |

All PRIMARY except where marked. The first row is enough.

## 6. Latency and cost

### Latency to first sound (DERIVED)

| Stage | Time | Basis |
|---|---|---|
| Deciding the player has finished | 738 ms | [LiveKit's open-weight detector at 10% false cut-offs](https://livekit.io/blog/turn-detector-v1-1) (PRIMARY, vendor). A stand-in only: its licence limits use to LiveKit Agents |
| Upload and transcription | 200 ms | **Assumption** |
| Parser | 5 ms | Assumption |
| Database match | 50 ms | **Assumption** |
| First audio | 100 ms | Assumption, near [measured 112–134 ms](https://www.codebridge.tech/articles/voice-ai-phone-agents-latency-benchmark) |
| **Parser path** | **about 1.1 s** | 738 + 200 + 5 + 50 + 100 = 1,093 |
| LLM fallback adds | 0.56–1.58 s | 407 ms (one developer) or 1,430 ms (Artificial Analysis), each + 150 tokens at ~1,000/s |
| **LLM path** | **about 1.65–2.7 s** | 1,093 + 557 = 1,650; 1,093 + 1,580 = 2,673 |

On the parser path, waiting for the player to finish dominates. On the LLM path, the model may cost as much or more. A "tap when done" option removes most of it.

### Cost

**Session assumed:** 2 minutes, 6 turns, each with 5 s of player speech, 6 s (90 characters) of reply, and 900 tokens in / 150 out. Four sessions per user per month, so 400 / 4,000 / 40,000 sessions. Stream 11 assumed 5 minutes; per-minute products scale up 2.5 times on that basis.

| Architecture | Latency | Per session | 100 users | 1K | 10K |
|---|---|---|---|---|---|
| All in browser | not found | $0 vendor | $0 | $0 | $0. With an LLM: fails on iPhone. With parser only: plausible, untested |
| **On-device ears + gpt-oss-20b on Groq, every turn** (see note) | 1.65–2.7 s | $0.0012 | $0.50 | $5 | $50 |
| Same, on DeepInfra | slower; not found | $0.0003 | $0.12 | $1.15 | $12 |
| **Groq, LLM on 40% of turns** (assumed share) | 1.1–2.7 s | $0.0005 | $0.20 | $2 | $20 |
| All hosted open (Groq Whisper + LLM + Kokoro) | 1.65–2.7 s | $0.0024 | $1 | $10 | $98 |
| One self-hosted 24 GB GPU, always on | not found | $0.49 / $0.05 / $0.005 | $197 | $197 | $197 **per GPU**; number needed not found |
| OpenAI realtime mini | [1.79 s](https://arxiv.org/html/2607.27453) | $0.025–0.046 ($0.019 at best) | $10–18 | $99–183 | $988–1,831 |
| ElevenLabs Agents, before LLM fees | [1.19 s](https://arxiv.org/html/2607.27453) | $0.16 | $64 | $640 | $6,400 |

**Note on ears.** "On-device" means [stream 22](22-open-source-ears.md)'s in-browser model, still unproven on iPhone. The browser's own speech recognition does not qualify there: on iOS 27 it usually [works once per tab, then hears silence](https://bugs.webkit.org/show_bug.cgi?id=326069) (PRIMARY). If the kill test fails, budget for the all-hosted row.

The two measured latencies are from phone calls, so they are not like for like with my estimates.

**Arithmetic (DERIVED):**

- **LLM:** 5,400 × $0.17/M + 900 × $0.36/M = $0.00124. The 150 output tokens per turn must include any reasoning tokens. On DeepInfra: 5,400 × $0.03/M + 900 × $0.14/M = $0.00029.
- **Whisper:** Groq bills [at least 10 s per request](https://console.groq.com/docs/speech-to-text) at $0.04/h: 6 × 10 ÷ 3,600 × 0.04 = $0.00067.
- **Kokoro:** 540 characters × [$0.99/M](https://deepinfra.com/hexgrad/Kokoro-82M/api) (PRIMARY) = $0.00053. Fixed templates can be cached, cutting this further.
- **GPU:** the cheapest 24 GB card on [Runpod](https://www.runpod.io/pricing) is an RTX A5000 at $0.27/h × 730 = $197; an L4 is $0.69/h, or $504. At 10K, 80,000 minutes a month with 10% of a day's use in the busiest hour and a 3× burst gives 13.3 callers. **How many GPUs that needs was not found.** One GPU at $197 still costs about twice the $98 all-hosted row, before anyone maintains it. Pay-per-use GPUs were not modelled.
- **Realtime mini:** [$10 in, $20 out, $0.30 cached, per million audio tokens; 10 tokens/s in, 20 tokens/s out](https://developers.openai.com/api/docs/guides/voice-latency-cost.md). Each reply re-bills the conversation so far, so caching decides the price. All figures assume about 800 tokens of text instructions per turn. No caching: 2,850 × $10/M + 720 × $20/M + 4,800 × $0.60/M = $0.0458. Good caching, with each spoken reply billed once uncached: $0.0247. If replies are cached immediately: $0.0189. OpenAI calls caching best-effort. Extra responses after tool calls and input transcription are excluded.
- **ElevenLabs:** 2 min × [$0.08](https://elevenlabs.io/pricing/agents).
- **Vercel compute:** about $0.00004 a session, or $1.73 at 10K. Ignored above.

## 7. Where this contradicts the corpus

1. **Stream 11: "pipelines are cheaper is wrong."** Overturned for this design. It compared streaming transcription billed by connection time. Per-utterance transcription plus an open LLM costs $0.0024, against $0.025–0.046.
2. **Stream 11: mic gating saves 60–70%.** Overstated. OpenAI now says [empty audio is filtered out and not counted](https://developers.openai.com/api/docs/guides/voice-latency-cost.md), provided voice-activity detection is on.
3. **Stream 11: pilot on OpenAI's mini.** Superseded by the open-first constraint and by its 51.0% task completion, second-lowest of eleven.
4. **Stream 11: Groq Whisper at $0.03/h.** Now $0.04/h with the 10 s minimum. The OpenAI mini token rates are confirmed.
5. **Stream 17: no long-lived process on Vercel.** Outdated: WebSockets and Daemons both arrived in October 2026, with the limits above.
6. **Issue 22 specifies a realtime provider over WebRTC.** The evidence favours the turn-based pipeline. Keep the adapter; change the first implementation.
7. **ADR-033 and the Phase 1 spec bar player-facing voice.** The voice-first request needs a superseding decision.

**Still supported:** "no self-hosted models" (on cost and upkeep, by a smaller margin than first written), and the Claims-only rule.

## What this means for Rally

- **Build order:** (1) parser and intent schema, testable by typing; (2) tap, transcribe, parse, answer from Claims; (3) LLM fallback behind an adapter.
- **LLM contract:** strict schema, low reasoning, server-side validation, a timeout, then "I didn't catch that" plus on-screen choices. Require an explicit `out_of_scope` intent. Start the timeout near 3 s and tighten it after measuring: 1.5 s could cut off about half of calls if the 1.43 s figure holds.
- **Confirm before acting.** Always show the parsed day, person and time. Valid JSON is not a correct answer.
- **Never let the LLM supply a person, a rating or a reliability figure.** It may only point at options the server already offered.
- **Test before choosing a model.** Record about 200 real utterances, some in a car, and score the parser, gpt-oss-20b (Groq and DeepInfra), PhoneLLM Mini and Granite on exact slot match. If the parser does not clearly win, send every turn to the LLM: at 1,000 users that costs $5 a month, not $2. Wrong dates count double.
- **Budget:** plan $5–10 a month of voice spend at 1,000 users. Cost is not the constraint; accuracy and turn-taking are.
- **Upgrade trigger:** move to Pipecat or LiveKit only if real sessions show players being cut off or unable to interrupt.

## Unknown

- Accuracy of any parser or model on tennis requests, and the share of turns a parser can handle: **not found**; must be measured.
- Latency of PhoneLLM Mini or Granite on Cloudflare: **not found**.
- Low-reasoning latency for gpt-oss-20b on Rally's own short prompts: published figures run from 407 ms to 1.43 s on Groq; **not found** for DeepInfra.
- How many callers one GPU can serve with an open speech, LLM and voice stack: **not found**.
- Whether a LiveKit worker runs on Vercel Daemons, including outbound UDP: **not tested**.
- In-browser LLM behaviour on iPhones newer than the 15 Pro.
- Together's current gpt-oss-20b price, and the size of Vercel AI Gateway's free credit: **not found**.
- Real session length, turns and frequency. Every monthly total above moves with them.

## Verification

Second pass on 2026-12-22 by a reviewer trying to refute the memo. Sources were reopened through a fetch service, in copies dated September to December 2026. No model was run and no latency was measured. The text above already includes these corrections.

| Claim | Outcome | What changed |
|---|---|---|
| B1 Classifier vs LLM | **Corrected** | Numbers match the paper. The memo had left out its main caveat: LLMs win when there is little labelled data, which is Rally's case |
| B2 gpt-oss-20b on Groq, price and schema | Confirmed | Added the limits: shape only, no streaming or tools |
| B3 Groq free tier, 31 sessions a day | **Corrected** | That is a floor; cached tokens are exempt. Ceiling 166 |
| B4 PhoneLLM Mini cheapest | **Refuted** | Granite, and gpt-oss-20b on DeepInfra, cost less. The missing JSON guarantee is confirmed |
| B5 No in-browser LLM on iPhone | **Corrected** | One iPhone 15 Pro only; tiny models did run, uselessly |
| B6 Low reasoning needed | **Corrected** | 7.00 s and 407 ms were different tests. Like for like on Groq: 6.75 s against 1.43 s. LLM path is now 1.65–2.7 s |
| B7 Open stack finished 43.0% | **Corrected** | Number right, inference wrong: 33 of 300 calls were voice-service failures, and three components changed at once |
| B9 Open full-duplex models | Confirmed | Added that closed models and pipelines also get arguments wrong |
| B10 Vercel WebSockets and Daemons | Confirmed | Added the duration caps |
| B11 $0.0012 a session | Confirmed | Arithmetic holds. Browser speech is not usable on iOS 27, so the row now assumes on-device ears |
| B12 $0.0024 all hosted | Confirmed | Kokoro's price is now PRIMARY |
| B13 OpenAI realtime mini | **Corrected** | Prompt-size assumption disclosed; realistic low end is $0.025, not $0.019 |
| B14 ElevenLabs $0.16 a session | Confirmed | $0.08/min, LLM fees extra |
| B15 Self-hosted GPU | **Corrected** | Minimum is $197 a month, not $504. "4 callers per GPU" misread a per-process limit, so the 4-GPU, $2,015 figure is withdrawn. Hosted still wins, by about 2 times at 10,000 users |

**Not rechecked:** the Cerebras row; PhoneLLM 30B's 72.3% and 331 ms; LiveKit's 738 ms; Cloudflare and Groq data-retention pages; Pipecat Cloud and LiveKit Cloud prices; AI Gateway's session cap; Supabase limits; the PersonaPlex and Ultravox rows; section 7's summaries of other streams.
