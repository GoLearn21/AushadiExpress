# Research Stream 20 — When Voice Beats a Screen

**Date:** 2026-12-22. Extends `11-realtime-voice-stack.md`; does not repeat its vendor or price tables.
**Grades:** PRIMARY = source page or paper opened. SECONDARY = search excerpt, or a third party reporting someone else's number. DERIVED = arithmetic shown. "Company claim" = unaudited.
**Load-bearing claims were independently re-checked on 2026-12-22**; corrections are made in place and listed under Verification.

## 1. Verdict

**Voice in, card out.** Voice is a strong way to *state* a short intent and a weak way to *compare people, hear caveats, or enter names*. Build one big talk button, and answer with one spoken sentence plus a card that persists. The evidence does not support voice-*only*, and does not support treating driving as a free win.

Voice is also not the moat. At the closest live analogue, a voice-first matchmaker, unhappy reviewers mention bugs or features most, and failure to meet anyone about three times as often as at a typical dating app (small sample, section 3).

## 2. Adoption is real; the share is overstated

| Figure | Date | Grade |
|---|---|---|
| [250M weekly users](https://www.bigtechnology.com/p/openai-chatgpt-search-is-about-20) of ChatGPT voice **plus dictation**, of 1.2B weekly = 20.8% (250/1,200) | Nov 2026 | SECONDARY (OpenAI executive, interview); share DERIVED |
| [Voice usage "nearly doubled"](https://help.openai.com/en/articles/20001638-retiring-advanced-and-standard-voice-in-chatgpt) after a model that listens continuously replaced turn-based voice | Jul–Dec 2026 | PRIMARY, company claim |
| [19% of US AI users call voice their primary mode; 27% mix](https://menlovc.com/perspective/2026-the-state-of-consumer-ai), so 54% (100 − 46) do not report speaking to it. Voice does not fall with age: 25% of 65+ vs 23% of Gen Z | Sep 2026 | PRIMARY (investor's survey) |
| Same survey: Alexa use fell 32% → 22%, Siri 25% → 20%; most talking today is "to produce text they then send themselves" | Sep 2026 | PRIMARY |

We found no split between conversation and dictation, so any "X% use voice mode" figure is unsupported.

## 3. What failed, what worked

| Case | Evidence | Lesson |
|---|---|---|
| Third-party voice apps | Second-week retention [3%, later 6%](https://voicebot.ai/2017/09/20/voice-app-retention-doubled-9-months-according-voicelabs-data/) (2017, PRIMARY, old). Google [removed all Conversational Actions on 13 Jun 2023](https://developers.google.com/assistant/ca-sunset) (PRIMARY) | A voice app nobody remembers to open dies |
| Voice shopping | 43 users interviewed: use [declined once novelty waned](https://scholarworks.sjsu.edu/cgi/viewcontent.cgi?article=6516&context=faculty_rsca), from slow interaction and mistrust, including opaque recommendations (PRIMARY) | Show why this person was picked |
| Voice hardware | Humane [wound down, assets sold for $116M](https://www.reuters.com/markets/deals/ai-startup-humane-wind-down-wearable-pin-business-sell-assets-hp-2025-02-19) (PRIMARY, Reuters) | Voice did not rescue a weak product |
| Wispr Flow (dictation) | Claims [~70% retention at 12 months](https://techcrunch.com/2026/05/09/voice-ai-in-india-is-hard-wispr-flow-is-betting-on-it-anyway/) (PRIMARY, company claim). Its founder calls starting with voice-to-*action* a mistake: he took such actions ["once every few weeks"](https://wisprflow.ai/post/the-master-plan) (PRIMARY) | Frequency makes the habit, not voice |
| **Known** (voice-first dating, 1:1 introductions) | Call designed for under 10 minutes [averages 26](https://known.com/llms.txt) (PRIMARY, company claim) | People will talk about themselves, once |

**Known is the case to study.** Its headline 80% introduction-to-date rate came from [early San Francisco testing](https://techcrunch.com/2025/12/19/known-uses-voice-ai-to-help-you-go-on-more-in-person-dates/). In May 2026 the founder said [60% of pairs say yes](https://www.nbcbayarea.com/news/local/stanford-known-dating-app-ai/4091043) (PRIMARY for the quote); a trade site cites [50%](https://www.datingindustryinsights.com/news/voice-ai-dating-startup-known-raises-9-7m-forerunner-nfx) (SECONDARY). These may measure different things. Among its **118 classifiable 1–3 star reviews**, [81% mention "bugs and features" (typical app 49%) and 26%, about 31 reviews, "couldn't connect" (typical 9%)](https://datingappreport.com/apps/596) (PRIMARY, third-party tally of 293 reviews tagged by a language model, updated 21 Dec 2026). The other side: half of all reviews are five-star, 27 report making a connection against 33 who could not, and the store average is 4.6. Many recent complaints are about approval queues and cities not yet served. Our reading, not something the source shows: a long call raises expectations, so an empty market hurts more. **Check coverage before the conversation.**

**Rally's frequency problem.** Core players average 39.5 occasions a year (0.93 × 616M ÷ 14.5M, corpus stream 09), or 0.76 a week (DERIVED; inputs confirmed in the [USTA report](https://www.usta.com/content/dam/usta/2026-pdfs/2026-us-tennis-participation-report.pdf)). That mean hides a wide spread. From the report's frequency chart, of 14.5M core players 6.7M (46%) play only 10–20 times a year, 4.0M (28%) play 21–49 times, and 3.8M (26%) play 50 or more, roughly weekly. Core also includes 4.1M under-18s. So a weekly habit is plausible for about a quarter of core players and not for the largest group. That this is too infrequent for a voice habit is our inference; no source tests it. **Rally must start the conversation** with a notification that opens straight into a one-breath question.

## 4. Task fit

| Rally task | Best mode | Why |
|---|---|---|
| "Find me a game Thursday after six" | **Voice** | Speech entry beats the phone keyboard [161 vs 53 wpm](https://hci.stanford.edu/research/speech/paper/speech_paper.pdf). Composing your own message shrinks the gain to [29% less time](https://dl.acm.org/doi/fullHtml/10.1145/3313831.3376861), and 14 of 27 still preferred typing (PRIMARY) |
| Declaring availability | **Voice, screen echo** | Dates and times are among the best-recognised entities: [89.8% averaged over 96 models](https://voicearena.com/__l5e/assets-v1/730680a2-7f31-4abc-8a11-c7a4698010a5/VoiceArena_Entity_Benchmark_Methodology.pdf) (PRIMARY) |
| Yes / no / rematch | **Either** | Our judgement: a tap is as fast when hands are free |
| Comparing players, reading a reliability record | **Screen** | Free recall of product details, two options in each of two categories: [94.55 by text vs 63.42 by voice](https://journals.sagepub.com/doi/10.1177/10949968251410949), a third less (N=170, p=.01, PRIMARY). A pilot study reported only in an appendix; **the unit is not stated, so do not read these as percentages** |
| Names, addresses, email | **Screen or pick-list** | Section 5 |
| Score at the court | **Tap first, voice optional** | Public, opponent listening |

**Public use is a minority behaviour.** Asked where they would take part in a voice-assistant interview, US adults chose [home 63%, car 31%, public places 17%, transit 14%](https://data.verasight.io/ai/where-voice-assistant-interviews-feel-acceptable) (N=1,000, May 2025, PRIMARY; a proxy, not app usage). Every voice action needs a silent twin.

**Voice hides the downside.** Eleven studies found voicebots [impair processing of cost information but not benefit information](https://link.springer.com/article/10.1007/s11002-025-09806-1) (PRIMARY, abstract only; the full text is paywalled). The studies are about shoppers choosing dearer upgrades, and the effect weakens when the voice is a human's. By analogy, and untested for people or reliability, a spoken "great match, though he cancels a lot" may land as "great match". Voice choices can also [cluster on the first item offered](https://www.sciencedirect.com/science/article/abs/pii/S0022435922000422) (PRIMARY, abstract), so the server's first pick effectively *is* the decision.

## 5. Recognition errors: names are the cliff

From the [Voice Arena entity benchmark](https://voicearena.com/__l5e/assets-v1/730680a2-7f31-4abc-8a11-c7a4698010a5/VoiceArena_Entity_Benchmark_Methodology.pdf) (Dec 2026, 96 models, PRIMARY):

| Entity | All models, exact | All, relaxed spelling | Ten best, relaxed |
|---|---|---|---|
| Person names | **17.2%** | 53.2% | 64.5% |
| Street addresses | 33.9% | 45.0% | 58.3% |
| Places | 61.2% | 64.0% | 82.0% |
| Dates and times | 89.8% | 89.8% | 97.8% |

- **Accent lowers overall accuracy, but does not explain the name problem:** all-entity accuracy is 66.9% for US speakers, 59.2% Indian, 56.4% Nigerian. Exact names are poor for everyone: about 19% for US speakers against 16% Indian (DERIVED, mean of the 96 models in Appendix E). Open Parakeet TDT 0.6B v3 gets 14.4% on Indian English and **14.0% on US English**.
- **Read the 17.2% as a hard case.** It demands the exact spelling of invented full names, at default settings with no supplied vocabulary. "Relaxed" accepts sound-alike spellings, which is closer to what matching against a known list needs.
- [Hume's separate test](https://www.hume.ai/blog/asr-entity-accuracy-benchmark) agrees: the five best systems average 44% on person names (PRIMARY; both publishers sell speech products or data).
- **A supplied list helps but does not solve it.** Given the correct street vocabulary, models still averaged [76%](https://arxiv.org/html/2602.12249v2). Matching a heard name phonetically to a personal database cut name errors by [up to 73.6%](https://arxiv.org/abs/2409.15353), relative to a system with no context. Whisper prompting cut errors on listed words by about 25% with 100 words but was [negligible at 500 or more](https://www.isca-archive.org/interspeech_2025/hou25_interspeech.pdf); picking the best 50 first restored a cut of about 40% (all PRIMARY). So **shortlist on the server, then prompt**.

**Agents fail beyond hearing.** On 278 identical tasks, voice agents completed [31–51% on clean audio and 26–38% with noise, accents and interruptions](https://raw.githubusercontent.com/mlresearch/v306/main/assets/ray26a/ray26a.pdf) (PRIMARY; synthetic voices, simulated users). The paper's headline comparison is a text agent at 85%, but that is a *reasoning* model. **Against a non-reasoning text model (54%), the best voice agent on clean audio was only 3 points behind (51%)**, falling 16 behind in realistic audio. Much of the gap is therefore reasoning, not voice. Of 77 agent-caused failures, spelling was 35.1%; poor grounding, such as acting without confirmation, 31.2%; and claiming actions never taken, or acting on the wrong item, 16.9%. Those models are superseded and the tasks harder than Rally's: a warning about architecture, not a forecast.

## 6. Latency and turn-taking

| Evidence | Finding | Grade |
|---|---|---|
| [54 people, LLM voice agents in VR](https://dl.acm.org/doi/full/10.1145/3719160.3736636) | 1.5 s most liked, but it was also the fastest tested (1.5 / 4.0 / 6.5 s). At 4 s the reply already *felt* slower; engagement, competence and willingness to return were clearly worse at 6.5 s. A natural filler (spoken line plus a gesture) improved **perceived speed only**, at 4 s and above. A loading icon and sound did not | PRIMARY |
| [36 people](https://link.springer.com/article/10.1007/s10209-025-01274-8) | Within 0.8 / 1.2 / 1.6 s, faster is better; low information density and single-turn answers win | PRIMARY |
| [InteractionBench](https://arxiv.org/html/2611.02430), Nov 2026 | Median reply **at the client, through the authors' proxy**: Gemini Live 1,115 ms, GPT-Live 1,210, GPT-Realtime-2.1 1,460. **Not usable as provider speed:** network delay is included and was 1.47 s for GPT-Live alone, unmeasured for the others. The Parakeet cascade's 1,050 ms is not a measurement either; the authors *placed* its reply 1.2 s after the turn. What does hold: in a 1.5 s mid-sentence pause, simple voice-activity endpointing (0.5 s) cut in 30 times of 30, Gemini Live 54%, GPT-Live 23%, GPT-Realtime 13% (28–30 synthetic items each) | PRIMARY |
| [LiveKit v1.1-mini](https://livekit.io/blog/turn-detector-v1-1), open weights | Needs **738 ms** to hold false cut-offs to 10%, 1,124 ms for 5%, over all 2,288 English turns. On short turns, which Rally will mostly hear, 893 and 1,237 ms | PRIMARY, vendor |
| [Same benchmark, Apache-2.0 models](https://github.com/livekit/eot-bench) | [turn-1](https://huggingface.co/p99lab/turn-1): **529 ms** at 10%, 912 at 5%, but heavy (the benchmark asks for a 20 GB GPU). [turn-1-mini](https://huggingface.co/p99lab/turn-1-mini), CPU: 862 and 1,169 ms. Plain voice-activity detection: 1,130 and 1,600 ms | PRIMARY, LiveKit's benchmark; small new publisher |

Cut-offs carry their own cost: in a 2026 workshop with 10 people prone to speaking anxiety, those interrupted while pausing [rushed, shortened answers and lost trust](https://dl.acm.org/doi/full/10.1145/3772363.3798435) (PRIMARY; not a general sample). Players will pause mid-sentence to recall their week. **Tune for patience.** Note that LiveKit's weights are not open source: the [licence](https://github.com/livekit/agents/blob/main/MODEL_LICENSE) calls them proprietary, permits use only with LiveKit Agents, and bars using their output to improve other models. The two Apache-2.0 models above are the open-source route.

## 7. Driving

- Voice is [slightly better than touch, but still a moderate cost against just driving](https://www.sciencedirect.com/science/article/abs/pii/S0001457517301768) (meta-analysis, PRIMARY abstract).
- Impairment [lingers up to 27 s after the interaction ends](https://pmc.ncbi.nlm.nih.gov/articles/PMC5256443), fading as it goes: severe at 3 s, moderate at 9 s, mild at 15 s. Separately, five days of practice reduced the interference *during* use but did not eliminate it. Older drivers fared worse (PRIMARY, 2016; 257 drivers, built-in systems of 2015 cars, not LLM voice).
- Errors and delay compound: with recognition errors plus 8-second delays, [over half of navigation tasks ran past 60 s](https://www.nhtsa.gov/sites/nhtsa.gov/files/documents/8122314_in_vehvoicecntrlitrfaceperformeval.pdf) (PRIMARY).
- Apple now has a CarPlay category for [voice-based conversational apps](https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf) (iOS 26.4+, guide dated 13 Oct 2026, PRIMARY). Voice must be the primary modality at launch; audio sessions stay open only while voice is in use; Apple's example of driving-safe design is not showing text or imagery in response to queries; every flow must be possible without the iPhone; and no CarPlay app may be social networking. Lists, alerts and action sheets on the *car's* screen are allowed. The entitlement is Apple's decision.
- Siri phrases for an app [must include the app name](https://developer.apple.com/design/human-interface-guidelines/app-shortcuts) (PRIMARY). That is the realistic "wake word".

Both routes need a native iOS app; Phase 1's web app cannot provide either.

## 8. Where this contradicts the corpus

1. **Stream 11's 700 ms claim is mis-sourced and over-read.** It credits Stivers et al. The [full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) has no 700 ms figure. It comes from [Kendrick & Torreira 2015](https://www.tandfonline.com/doi/abs/10.1080/0163853X.2014.955997): 195 responses in telephone calls between *people*, not ten languages. The human-to-agent study above found clear harm by 4 s but tested nothing between 1.5 and 4 s, so the true threshold is unknown.
2. **Stream 11's "realistic p50 500–800 ms" is unproven, and looks optimistic for open weights.** InteractionBench cannot refute it for hosted models, because its 1.1–1.5 s includes the authors' network delay. For open weights, turn detection alone consumes 529–862 ms at a 10% cut-off rate, before any recognition, model or speech time. Rally must measure its own.
3. **ADR-033's "voice proposes and a tap commits" cannot be hands-free.** It does not strictly breach CarPlay's rules, since a tap could sit on the car's screen, but it cannot rely on the phone. Either driving is propose-only, or the ADR changes.
4. **ADR-033's score-entry exception is the weakest of its three moments**: public, overheard, and quick to tap. Availability is the strongest.
5. **Spec story 42 keeps Reliability off the Offer; the founder now wants it to drive selection.** Evidence supports using it silently in ranking and showing it on the card, not relying on a spoken caveat.

Confirmed: ADR-033's "never a wake word" and explicit start.

## 9. Design rules

Numeric targets are our judgement, set from the evidence cited.

| # | Rule | Basis |
|---|---|---|
| 1 | One button. Every voice action has a tap twin, and typing always works | §2, §4 |
| 2 | Speak **one** player; keep up to three on the card | [12 blind or low-vision shoppers preferred three](https://dl.acm.org/doi/10.1145/3772318.3791681). Contested: [48 users booked faster with more options per turn](https://academic.oup.com/iwc/article/21/4/276/717602), without losing success (both PRIMARY) |
| 3 | One or two sentences, about 4 s, then stop. Full sentences for dates and times | [Google guidance](https://cloud.google.com/dialogflow/cx/docs/concept/voice-agent-design); [72-person study](https://dl.acm.org/doi/fullHtml/10.1145/3491102.3517684): full replies ran 4.03 s, and full sentences were clearer for calendar items (PRIMARY) |
| 4 | Never ask a user to say or spell a name. The server offers people; users say "yes", "next", "the first one" | §5 |
| 5 | Resolve spoken courts and past partners against a short local list; if unsure, show choices | §5 |
| 6 | First sound at 1.5 s median; a natural filler by 2 s; at 4 s, fall back to the card | §6 |
| 7 | Prefer waiting to interrupting; let the user barge in at any time | §6 |
| 8 | Echo low-stakes details inside the reply. Explicit yes only before anything that reaches another person | [Google](https://developers.google.com/assistant/conversation-design/confirmations): explicit only where misunderstanding is costly or hard to undo; its own examples include names and messages sent on the user's behalf (PRIMARY; legacy guidance from the platform Google closed in 2023) |
| 9 | Fixed server state machine; the model only fills slots. Say "done" only after the database write returns | §5 |
| 10 | Offer the next possible utterance automatically for first-time users, on request later | Failed stages fell from [31% to 11% on request and to 1 of 162 when automatic](https://www.porcheron.uk/assets/pubs/2020/kirschthaler2020what.pdf) (PRIMARY) |
| 11 | Speak reliability as a count: "kept nine of his last ten". No adjectives, and always on the card | §4 |
| 12 | Driving: at most two exchanges, no browsing, no sign-up, no scores | §7 |

## What this means for Rally

- **Build:** push notification → talk button → one sentence → card. Example: *"Sam, about your level, kept nine of his last ten. Thursday at six, Mitchell Park. Want it?"*
- **Do not build first:** CarPlay, wake words, long voice onboarding, or free-form agent chat. Cap onboarding at about 60–90 seconds (our judgement).
- **The open-source path is viable** because Rally's vocabulary is small. It fails if the product depends on open dictation of names. Spend engineering on turn detection, not voice quality.
- **ElevenLabs can wait.** Nothing here shows premium voice quality fixing recognition, turn-taking or liquidity.
- **Test before committing**, with about 20 real players including non-native speakers: task completion by voice versus tap, wrong-commit rate (target zero), cut-off rate, and share choosing voice again in week two. If tap wins on completion *and* repeat use, demote the button to a shortcut.
- **Founder decision needed:** may a spoken "yes" commit a match? If so, limit it to a full read-back with a free cancellation window, and amend ADR-033.

## Unknown

- ChatGPT voice-mode users excluding dictation; retention of voice versus text users: **not found**.
- Any retention or completion data for a voice-first *sports* partner app: **not found**.
- Known's cohort retention, or audited date rate: **not found**.
- Recognition accuracy on tennis terms, court names or court-side wind noise: **not found**. Must be measured.
- Residual distraction from current LLM voice modes; the studies cited are 2016–2017.
- Whether Apple would grant Rally the CarPlay entitlement, given the social-networking ban.
- Whether voice raises commitment or show-up rates: **no evidence either way**.
- What unit the text-versus-voice recall study used: **not found** in the article or its appendix.
- Provider reply latency with network delay removed: **not found**.

## Verification

Independent adversarial check, 2026-12-22. Every source below was opened, some through a fetch service; the upgrade study was available as an abstract only. Only the 14 load-bearing claims were re-checked. Other rows keep the original researcher's grade.

| Claim | Outcome |
|---|---|
| V4 Known's reviews | **Corrected.** Percentages hold, but the base is 118 unhappy reviews, not 288. The category is "bugs *and features*". "Voice does not replace supply" is our inference |
| V6 39.5 occasions a year | **Corrected.** Arithmetic holds (572.9M ÷ 14.5M = 39.5; ÷ 52 = 0.76). The mean hides a 46% / 28% / 26% split |
| V9 Recall by voice | **Corrected.** Figures hold; pilot study, unit not stated, two options in each of two categories |
| V10 Cost versus benefit | **Confirmed** from the abstract. The step to reliability is untested |
| V11 Names 17.2%, dates 89.8% | **Confirmed.** Invented names, exact spelling, default settings |
| V12 Accent | **Corrected.** Figures hold, but Parakeet is no better on US names (14.0%), so 14.4% is not an accent effect |
| V13 Supplied vocabulary | **Confirmed.** The 73.6% is relative to no context |
| V14 Text versus voice agents | **Corrected.** The 85% is a reasoning model; like for like on clean audio the gap is 3 points |
| V15 Delay and fillers | **Corrected.** Fillers improved perceived speed only; nothing tested between 1.5 and 4 s |
| V16 Reply latency | **Corrected, downgraded.** Includes proxy delay; the cascade's timing was assigned, not measured. Cut-in rates stand |
| V17 LiveKit detector | **Confirmed.** Short turns are slower, and Apache-2.0 alternatives exist |
| V19 Driving | **Corrected.** 27 s holds. The practice finding concerns interference during use, and practice did reduce it |
| V20 CarPlay | **Confirmed.** "No text or imagery" is Apple's example, and car-screen templates are allowed, so the ADR-033 conflict was overstated |
| V22 Confirmations | **Confirmed.** Legacy guidance |

**Effect on the verdict:** "voice in, card out" stands. The latency argument against hosted models does not, and the general case that voice agents fail is weaker than first written. The case for short server-side lists, patient turn detection and never dictating names is unchanged.
