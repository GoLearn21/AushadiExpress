# 28. Web voice: platform reality

**Date:** 2026-12-22. **Extends:** `11-realtime-voice-stack.md` (assumed a native client), `21-driving-and-hands-free.md`, `../roadmap/NATIVE-AND-STORES.md` (ADR-036).
**Grades:** [P] I opened the source. [S] search excerpt or third party. [D] my arithmetic or inference. [C] our corpus. Bug-tracker entries are user reports unless a WebKit engineer is named. Nothing here was tested on a device by us.

## Verdict

1. **A web pilot can do tap-to-talk voice on both phones.** The dependable web path is: browser microphone, our server does the listening and speaking, audio plays back in the page.
2. **Do not build on the browser's free speech features on iPhone.** On iOS 27.0 to 27.3 the recogniser typically works once and then goes deaf for a minute or so or until Safari is force-quit, and the built-in voice silences the open microphone. Apple's engineers have fixed both in WebKit's development code (7 November and 14 December), but neither fix is in the published 27.3 source. Look again when iOS 27.4 ships.
3. **Free, good speech recognition exists, but only in a native shell.** Apple's on-device recogniser is callable from Capacitor through an open-source plugin.
4. **Ladder: Safari/Chrome tab, then a Capacitor iOS shell with native ears, then CarPlay if car use is proven.** The phone number in file 21 sits beside the first rung.

## (a) Microphone and audio in the browser

Current iOS is [27.3.1](https://developer.apple.com/news/releases), released 21 December 2026; 27.4 is in beta [P]. About [61% of a telemetry sample is on iOS 27 and 32% on iOS 26](https://telemetrydeck.com/survey/apple/iOS/majorSystemVersions) (end Nov 2026) [S], so iOS 27 behaviour is the one that matters.

| Issue on iPhone | Status | What to do |
|---|---|---|
| `speechSynthesis` mutes the live mic track. [iOS 26.7: 0 of 4 runs; 27.0.1: 4 of 4](https://bugs.webkit.org/show_bug.cgi?id=218815); also seen on 27.2 and in a WKWebView app [P] | Fixed in iOS 14.4, regressed in iOS 27, [fixed again in WebKit's main code on 7 Nov 2026](https://commits.webkit.org/326042@main). **Not yet in users' hands:** the change is absent from the [27.3 source](https://github.com/WebKit/WebKit/blob/WebKit-7626.1.17/Source/WebCore/platform/cocoa/PlatformSpeechSynthesizerCocoa.mm), and the 27.3 and 27.4 beta notes do not mention it [P] | Do not call it while iOS 27.0-27.3 phones are common. Play server audio instead |
| [Output crackles while an echo-cancelled mic is open](https://bugs.webkit.org/show_bug.cgi?id=326286) on 27.0 and 27.0.1 [P] | Original reporter: gone on 27.2 (23 Nov, one iPhone 16). Bug still open, and the 27.2 notes list no such fix | Keep echo cancellation on. Turning it off moved sound to the earpiece |
| [Mic goes permanently dead after an audio-service reset](https://bugs.webkit.org/show_bug.cgi?id=319706): about 20% of one telehealth firm's iPhone/iPad visits in a day [P] | [Fixed in Safari 27.2](https://developer.apple.com/documentation/safari-release-notes/safari-27_2-release-notes) [P] | On older versions, say "please close and reopen" |
| [Capture goes silent while the track still reads "live"](https://bugs.webkit.org/show_bug.cgi?id=325272); seen on 27.2.1 [P] | Open | Keep an AudioContext running. Watch the input level, not the track state |
| [Home Screen apps ask for the mic on every launch](https://bugs.webkit.org/show_bug.cgi?id=327237). One developer's report, tested on iOS 26.6.2. Safari has a [per-site Allow setting](https://support.apple.com/guide/iphone/browse-the-web-privately-iphb01fc3c85/ios), which the player must switch on; the default is to ask [P] | Open | Prefer a Safari tab for voice |
| [Opening a new-tab link from a Home Screen app](https://bugs.webkit.org/show_bug.cgi?id=332895) makes later capture fail until force-quit (shown for camera, also seen for mic) [P] | Open | No `target=_blank` anywhere |
| [AirPods can go silent and the page freeze](https://bugs.webkit.org/show_bug.cgi?id=326286) when the mic opens (one report) [P] | Not found | Put AirPods in the test matrix |

**Screen lock.** File 21 says iOS loses the mic after lock. That is true of [Home Screen apps](https://bugs.webkit.org/show_bug.cgi?id=239602), but the same thread says a **Safari tab keeps it** "even if backgrounded or screen locked" (Dec 2023) [P]. I found no iOS 27 retest. Android Chrome [loses the mic about 5 seconds after lock](https://issues.chromium.org/issues/406162248) (confirmed by a Google tester Sept 2025; still tracked at Chrome 149, June 2026) [P]. The answer for both is to hold a screen wake lock, which works in [Home Screen apps since iOS 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/) [P].

**Autoplay.** The tap that starts the session also unlocks sound. WebKit says media from a live capture [autoplays while the page is capturing](https://webkit.org/blog/7763/a-closer-look-into-webrtc/) (2017) [P].

**Audio session API.** `navigator.audioSession` exists in [Safari 16.4+, not Chrome](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/AudioSession.json) [P]. Leave it on `auto`: one developer found that setting `play-and-record` first [made every recognition session deaf](https://bugs.webkit.org/show_bug.cgi?id=321436) [P].

**AudioWorklet** works, and Safari 27.3 [fixed several faults in it](https://developer.apple.com/documentation/safari-release-notes/safari-27_3-release-notes) [P]. Use it for the level meter and end-of-speech detection, not for transport.

## (b) The browser's own speech recognition

| | iOS Safari | Android Chrome | Desktop Chrome |
|---|---|---|---|
| Works for repeated turns | **No on iOS 27.0-27.3** (below) | Yes, one utterance at a time: `continuous` ["has no effect"](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/SpeechRecognition.json) [P] | Yes |
| `processLocally`, `available()`, `install()` | [No](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/SpeechRecognition.json) [P] | No [P] | Chrome 139+, and Firefox 160+ [P] |
| `phrases` (bias to names) | No [P] | No [P] | Chrome 142+. Firefox 160 accepts it but ignores it [P] |
| Where audio goes | [Siri's engine](https://webkit.org/blog/11648/new-webkit-features-in-safari-14-1); Siri must be on [S] | [May go to a remote server](https://webaudio.github.io/web-speech-api) and the page cannot require otherwise [S] | On device if requested |

Two WebKit bugs are decisive: [321436](https://bugs.webkit.org/show_bug.cgi?id=321436) and [326069](https://bugs.webkit.org/show_bug.cgi?id=326069), "SpeechRecognition only works once per tab" [P]. In the first, eight developers report failures, one on iOS 26.6 (after media playback) and seven on iOS 27.0 to 27.3 beta 1, in Safari tabs and Home Screen apps, last comment 3 December. The first session transcribes; later ones usually return nothing.

- **How often:** 8 of 8 follow-up sessions deaf in one test; 57 of 76 sessions silent in another developer's log.
- **It is not always permanent.** Three reporters say it recovers after waiting (45 seconds in one test, 1 to 2 minutes in another). Force-quitting usually restores one session. Reloading the page does not help.
- **Workaround:** a spoken phrase before every session, and never stopping one early. Two developers confirm it. It relies on `speechSynthesis`, which mutes any other open microphone track.
- **A fix exists but has not shipped.** An Apple engineer found the cause, and the [fix merged on 14 December 2026](https://github.com/WebKit/WebKit/pull/84786). It is absent from the [27.3 source](https://github.com/WebKit/WebKit/blob/WebKit-7626.1.17/Source/WebKit/WebProcess/Speech/SpeechRecognitionRealtimeMediaSourceManager.cpp), which was cut on 7 November. The first 27.4 beta notes do not mention it. No release date found.
- One reporter adds that a native recogniser inside a WKWebView wrapper of the same app "works reliably for every session".

So this is a temporary fault, not a permanent limit. It still rules out the pilot: phones on 27.0 to 27.3 will be in players' hands for months [D], and names cannot be biased on iPhone or Android either way.

This also corrects an older position: a WebKit engineer said in [2021](https://bugs.webkit.org/show_bug.cgi?id=225298) that recognition was unavailable in Home Screen apps. The 2026 reports show it now starts there.

## (c) Running models inside the browser

| Model | Smallest practical download | Licence |
|---|---|---|
| [Silero VAD](https://huggingface.co/onnx-community/silero-vad) (is someone speaking?) | 2.2 MB, or 0.64 MB int8 [P] | MIT |
| [Smart Turn v3.2](https://huggingface.co/pipecat-ai/smart-turn-v3) (have they finished?) | 8.7 MB [P] | BSD-2 |
| Moonshine Small Streaming (listening), file 22's pick | ~142 MB [C] | MIT |
| Phonon 31M (speaking), file 23's pick | 64.5 MB [C] | Apache-2.0 / MIT |

- **WebGPU** is [on by default in iOS 26](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status) and in Chrome on most Android 12+ phones. Samsung's Xclipse graphics are still "TBD" [P].
- **Storage is not the limit.** An origin may use [up to 60% of disk in a browser or Home Screen app, 15% in another app's web view](https://webkit.org/blog/14403/updates-to-storage-policy/) [P]. But Safari tabs [lose script-written storage after 7 days without a visit](https://webkit.org/tracking-prevention/), while Home Screen apps are exempt [P].
- **Memory is the limit.** On an iPhone 16 Pro Max, iOS killed a page at [2,048 MB](https://github.com/huggingface/transformers.js/issues/1827) [P, one developer]. In October he found that about 0.8 GB of model data fitted and 1.09 GB did not. **On 17 November he got the 1.09 GB model (LFM3 1.7B) running** on the same phone, by streaming weights from disk through an undocumented behaviour of the runtime. So a small conversational model in the page is possible on a top phone, but it is a 1 GB download resting on a fragile workaround. Not for this pilot [D]. Limits on cheaper iPhones: not found.
- **Fast WASM needs cross-origin isolation** ([COOP plus COEP](https://webkit.org/blog/12140/new-webkit-features-in-safari-15-2)) [S]. Isolation [blocks resources that have not opted in and cuts contact with popups](https://web.dev/articles/cross-origin-isolation-guide) [S], which could break popup sign-in and map tiles [D]. A 2 MB detector does not need threads [D].

**Where I differ from file 22.** It makes in-browser Moonshine the default ears, while saying nobody has published iPhone numbers for it and that its stock build needs isolation. I would start with server ears and ship only the voice detector in the page. Ears plus voice is about 207 MB (142.5 + 64.5) [D], or about 182 MB with the smaller Phonon runtime in file 23 (142.5 + 39.7) [D]. Either is too much before a first hello. Run file 22's one-day iPhone test; if it passes, load the model in the background after the first session.

## (d) Free native ears

| | Apple | Android |
|---|---|---|
| API | [SpeechTranscriber, iOS 26+](https://developer.apple.com/documentation/speech/speechtranscriber); fall back to DictationTranscriber, also iOS 26+ but for older phones [P] | [ML Kit speech recognition](https://developers.google.com/ml-kit/genai/speech-recognition/android): beta, no SLA. Basic on Android 12+, Advanced on listed phones [P] |
| Audio leaves the phone? | [Not to Apple](https://developer.apple.com/documentation/speech/asking-permission-to-use-speech-recognition). The older SFSpeechRecognizer sends it by default, unless the app sets [`requiresOnDeviceRecognition`](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition), which Apple says is less accurate [P] | The older platform recogniser is ["likely to stream audio to remote servers"](https://developer.android.com/reference/android/speech/SpeechRecognizer) and not meant for continuous use [P] |
| Player and court names | [Up to 100 custom phrases, documented for DictationTranscriber](https://developer.apple.com/documentation/speech/analysiscontext/contextualstrings) [P] | Not found |

**Accuracy.** An [independent July 2026 test](https://github.com/Inkvi/apple-speech-benchmark-repro), run on a Mac [P]: clean read speech, Apple 1.82% word errors, Whisper base 5.01%; earnings calls, Apple 12.03%, Parakeet v2 about 11.2%. So Apple's free ears beat Whisper base. Moonshine was not in that test. I found no test covering courtside wind, a car cabin or tennis surnames.

**Capacitor plugins:**

| Plugin | Licence | Fit |
|---|---|---|
| [Capgo speech-recognition](https://github.com/Cap-go/capacitor-speech-recognition) [P] | MPL-2.0; v9 needs Capacitor 9 | **First choice, with settings.** Its default is the older recogniser, which can send audio to Apple. Set `useOnDeviceRecognition: true` and `iosTranscriber: 'dictation'` to get DictationTranscriber on iOS 26+. Takes custom phrases on iOS; Android ignores them. README says it is built with heavy AI use, and a legacy switch exists because some iOS 26 devices gave no partial results |
| [Capawesome speech-recognition](https://capawesome.io/docs/sdks/capacitor/speech-recognition) [P] | Paid, [from $19/month](https://capawesome.io/pricing/) | Fallback. No continuous listening |
| [Community speech-recognition](https://github.com/capacitor-community/speech-recognition) and [text-to-speech](https://github.com/capacitor-community/text-to-speech) [P] | MIT | Recognition README shows no SpeechAnalyzer option; text-to-speech is usable |

Capacitor also [grants web capture to the app's own pages](https://raw.githubusercontent.com/ionic-team/capacitor/main/ios/Sources/Capacitor/WebViewDelegationHandler.swift) [P], so the repeated Home Screen prompt disappears [D]. Native speech and web microphone must not run together: the mute bug above also hit a WKWebView app.

## (e) Free native brains

| Option | Reach | Verdict |
|---|---|---|
| Apple Foundation Models, on device | [iPhone 15 Pro and later](https://developer.apple.com/documentation/foundationmodels/detecting-available-apple-foundation-models), Apple Intelligence on; 3B or 20B model, 4K-8K context [P] | Optional, later |
| Apple Private Cloud Compute | iOS 27, 32K context, ["no cloud API cost"](https://developer.apple.com/private-cloud-compute) for Small Business Program members under 2M first-time downloads; [per-user daily limit](https://developer.apple.com/documentation/foundationmodels/adding-server-side-intelligence-with-private-cloud-compute) [P] | Most interesting free brain. Same phones only |
| Gemini Nano via [ML Kit](https://developers.google.com/ml-kit/genai) | Listed phones, beta, per-app quota, foreground only [P] | No |

The ready-made bridge, [`@capacitor/local-llm`](https://capacitorjs.com/docs/apis/local-llm), is "experimental. Support is not provided" and caps Android replies at 256 tokens [P]. A free brain on some phones also means two behaviours to test. Rally's model only turns speech into a structured request; the server computes every fact [C]. That job is small, so keep one server model.

## (f) Where this contradicts the corpus

| Corpus says | Evidence now |
|---|---|
| File 11: iOS echo cancellation "handles it well" | File 11 describes native apps, so this adds to it rather than contradicting it. On the web, output broke on iOS 27.0-27.0.1 and is reported fixed in 27.2. The reporter's clean native test had voice processing **off**, so native echo cancellation on 27.0.x is unproven too |
| File 11: weighs only paid provider sessions | Misses free on-device recognition, which removes the listening bill inside a shell. Its Ktor/KMP client is superseded by ADR-031/036 [C] |
| File 21: iOS voice after lock is "Mic lost" | Home Screen apps yes; Safari tab reportedly no (2023, untested on iOS 27) |
| ADR-036: iOS plugins are push, share, haptics | Add speech. It is the strongest native function for guideline 4.2 [D] |
| ADR-036: Android ships as a TWA | The page runs in the browser, so Capacitor plugins cannot reach it [D]. But the Android wrapper is a real app and can [exchange messages with the page](https://developer.chrome.com/docs/android/post-message-twa) since Chrome 115 [P], so custom native speech code is possible [D, untested]. A Capacitor shell is the simpler route, not the only one. TWA is fine for launch |

## What this means for Rally

| Rung | Build | Ears / voice | Move up when |
|---|---|---|---|
| **1. Web pilot** | Normal tab. One large talk button, wake lock, visible transcript, typing always available | Page mic to our server; open-source speech there; audio streamed back. In-browser ears if file 22's test passes | Voice is used repeatedly and players ask for reminders |
| **1b. Phone line** | File 21 | Server | Drivers ask for it |
| **2. Capacitor iOS** | Same web UI, bundled | DictationTranscriber with nearby player and court names, on device; native or server voice; same server brain | Players talk to it in cars |
| **2b. Android** | Stay on the TWA with rung 1 voice | Server | Android share justifies a second shell |
| **3. CarPlay** | Native Swift; request the [voice conversational entitlement](https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf) (iOS 26.4+) | As rung 2 | Apple approves. The guide bars "gaming or social networking" for all CarPlay apps, requires voice as the main way to use the app from launch, and allows only one app category [P]. Plan nothing on it |

**Rules for rung 1:**

1. Take turns. Ignore the mic while Rally speaks; a tap interrupts. Allow talking over it only after passing device tests on iOS 27.2+.
2. Detect silence by level. After 3 seconds of flat zero, reopen the mic; if that fails, offer typing. (3 seconds is my starting value.)
3. Reopen the mic on `mute`, `ended` and return to the page.
4. Do not push "Add to Home Screen" on voice users. The cost: iOS web push [needs that install](../roadmap/NATIVE-AND-STORES.md) [C], so use SMS or email for match alerts.
5. Set sign-in cookies from the server, so the 7-day storage rule does not sign weekly players out [D].
6. Get explicit consent before audio reaches any third-party AI ([guideline 5.1.2(i)](https://developer.apple.com/app-store/review/guidelines/)) [P]. On-device ears shrink that disclosure to text.
7. No wake word on the web. The page must be open and listening anyway.

**Test before promising anything:** iOS 26, 27.2 and 27.3.1; one Pixel, one Galaxy; speaker, AirPods and car Bluetooth; ten turns in a row; lock and return; an incoming call. 

## Unknown

- Which iOS release will carry the two speech fixes. Both are in WebKit's main code; neither is in the 27.3 source. 27.3.1 (21 December) and 27.4 beta were not tested by anyone I found.
- Whether a Safari tab still keeps the mic after lock on iOS 27.
- Recognition accuracy for player names, wind, and car noise, on any engine.
- The Private Cloud Compute daily limit: not found. Whether any Capacitor plugin exposes it or tool calling: not found.
- Share of Rally's players with Apple Intelligence phones: not found.
- Microphone behaviour inside a TWA: no source found.
- Whether Apple would class a tennis partner finder as social networking for CarPlay.

## Verification

Second reader, 2026-12-22. Every source below was opened again. Bug pages were read through a fetch service, in copies dated 30 November to 22 December. Nothing was tested on a device.

| ID | Claim | Outcome |
|---|---|---|
| 28-01 | iOS 27 recogniser works once, then goes deaf | **Corrected.** Symptoms and dates match. Missed: it often recovers after a wait, and a fix merged on 14 December under a sister bug (326069). Not in the 27.3 source |
| 28-02 | `speechSynthesis` mutes the open mic on iOS 27 | **Corrected.** The 0 of 4 and 4 of 4 figures match (two different phone models). The earlier fix was iOS 14.4. Missed: fixed again in main code on 7 November, unshipped |
| 28-03 | Echo-cancelled mic crackles on 27.0 and 27.0.1, gone on 27.2 | **Corrected.** The report matches. It does not contradict file 11, which describes native apps |
| 28-04 | Home Screen apps re-prompt for the mic on every launch | **Confirmed**, but it is one developer's report on iOS 26.6.2, and its Safari comparison result was left blank. Apple's own guide confirms the per-site Allow setting |
| 28-07 | Wake lock works in Home Screen apps from iOS 18.4 | **Confirmed** |
| 28-08 | On-device web recognition is desktop Chrome only | **Corrected.** Firefox 160 (10 November 2026) also has it on desktop. Still absent on Android Chrome and Safari, so the conclusion holds |
| 28-09 | 2,048 MB limit; 1.09 GB of model does not fit | **Corrected.** The limit is real, but the same developer got the 1.09 GB model running on 17 November. Storage quotas confirmed |
| 28-11 | Ears plus voice is about 207 MB | **Confirmed** from both vendors' file sizes: 142.5 + 64.5 = 207.0. A smaller runtime brings it to about 182 |
| 28-13 | SpeechAnalyzer keeps audio off Apple's servers; the older recogniser does not | **Corrected.** True by default, but the older one has an on-device-only switch |
| 28-14 | Up to 100 custom phrases, documented for DictationTranscriber | **Confirmed.** It also accepts a custom language model with pronunciations |
| 28-16 | Open-source Capacitor plugin exposes Apple's on-device recogniser | **Confirmed** (licence file, version 9.0.1), but on-device mode is off by default |
| 28-18 | A TWA cannot use native speech | **Corrected.** Capacitor plugins cannot run there, but custom native code can talk to the page |
| 28-21 | CarPlay voice entitlement from 26.4; no social networking | **Confirmed** in the guide dated 13 October 2026. Whether a partner finder counts is still a guess |
| 28-22 | Disclosure and permission before sharing with third-party AI | **Confirmed**, guideline 5.1.2(i) |

**Not rechecked:** the other bugs in section (a), the Android lock report, the accuracy benchmark, section (e), the other plugins and the [S] items.
