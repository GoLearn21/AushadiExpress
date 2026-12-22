# 21. Driving and hands-free

**Date:** 2026-12-22. **Extends:** `11-realtime-voice-stack.md`, ADR-033, CONVERSATION-RECORD Q4-Q6.
**Verified:** 2026-12-22, second pass (see Verification at the end).
**Grades:** [P] I opened the source. [S] search excerpt or third party. [D] my arithmetic or inference. Not legal advice.

## Verdict

1. **A tap-to-start voice session on a mounted phone fits the state statutes of all five states, for adult, non-commercial drivers** [D]. Design to California, the strictest on touch: phone mounted, one tap. Two limits: Texas cities may set stricter rules, and the single tap only works if Rally is already open. Unlocking, opening the app and tapping the mic is more than one.
2. **Hands-free is not the same as safe.** Talking to an AI costs about as much attention as a phone call. Never market Rally as "safe while driving".
3. **The cheapest real car surface is a phone number, not an app.** "Hey Siri, call Rally" works through any car's phone system with no entitlement, wake-word engine or app review.
4. **CarPlay is open to voice apps, including small developers.** At least one small team documents its approval and two solo developers have shipped. None finds people, so whether Apple accepts a partner-finding app is still unknown. Android Auto has no such category.
5. **Do not build a wake-word engine.** Borrow Siri's and Google's.
6. **A web app is a weak car surface.** Use it parked or courtside.

## (a) The law in five states

| State | What binds Rally | One tap to start? | Penalty |
|---|---|---|---|
| CA | [VEH 23123.5](https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=VEH&sectionNum=23123.5): no holding and operating unless voice-operated and hands-free. Hand use only if mounted, and only to activate or deactivate a function with "a single swipe or tap" [P] | Yes, mounted | $20 base, then $50, before added court fees |
| TX | [545.4251](https://law.justia.com/codes/texas/transportation-code/title-7/subtitle-c/chapter-545/subchapter-i/section-545-4251/): bans reading, writing or sending messages meant for another person; hands-free use is an affirmative defence. [545.425](https://law.justia.com/codes/texas/transportation-code/title-7/subtitle-c/chapter-545/subchapter-i/section-545-425/) defines hands-free as no hands "except to activate or deactivate a function", and requires it in school crossing zones [P] | Yes under state law. [Cities may ban device use citywide](https://law.justia.com/codes/texas/transportation-code/title-7/subtitle-c/chapter-545/subchapter-i/section-545-4252/) (545.4252(e)), and 545.425(b-2) contemplates bans that include hands-free [P] | $25-$99, then $100-$200; up to $4,000 and a year in jail if the offence causes death or serious injury |
| FL | [316.305](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0300-0399/0316/Sections/0316.305.html): bans typing and reading for nonvoice messaging, exempts a touch to "activate, deactivate, or initiate". [316.306](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0300-0399/0316/Sections/0316.306.html): no handheld use in school zones, or in work zones with crews present [P]. Statewide handheld bills [died in March 2026](https://www.flsenate.gov/Session/Bill/2026/1152) [S] | Yes, not held | 3 points in those zones |
| GA | [40-6-241](https://law.justia.com/codes/georgia/title-40/chapter-6/article-11/section-40-6-241/): no holding or supporting a device with any part of the body; no reading or sending text; voice-to-text allowed; general due-care duty [P] | Yes, not held | Up to $50 / $100 / $150 |
| NY | [VAT 1225-d](https://www.nysenate.gov/legislation/laws/VAT/1225-D): the offence is *holding* a device while viewing, composing or requesting a web page; holding it conspicuously is presumed to be use. This section governs an app session. [1225-c](https://www.nysenate.gov/legislation/laws/VAT/1225-C) covers phone-network calls and allows hands-free ones even if a hand starts them [P] | Yes, not held | $50-$200, rising to $450 |

- **One earbud only.** CA bans covering [both ears](https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=VEH&sectionNum=27400), NY bans [more than one earphone](https://www.nysenate.gov/legislation/laws/VAT/375), and FL's [headset ban](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0300-0399/0316/Sections/0316.304.html) excepts one-ear phone headsets [P].
- **Under 18:** CA bans use [even hands-free](https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=VEH&sectionNum=23124) [P]. Texas does too: [545.424](https://law.justia.com/codes/texas/transportation-code/title-7/subtitle-c/chapter-545/subchapter-i/section-545-424/) covers "a handheld or hands-free device" [P]. [IIHS](https://www.iihs.org/research-areas/distracted-driving/electronic-device-laws) lists no such ban in FL, GA or NY [P].
- **Looking counts when the phone is held.** A California appeal court held in June 2025 that viewing a map on a phone in the hand is "operating" it ([People v. Porter](https://courts.ca.gov/opinions/archive/H052404.PDF)) [P]. It did not decide the case of a mounted phone.
- **Direction of travel:** [33 states plus D.C.](https://www.ghsa.org/state-laws-issues/distracted-driving) ban handheld phone use for all drivers [P].

A match card, map or transcript that the driver must read breaks the *design* premise everywhere. It is not illegal everywhere: Georgia bans reading internet data on a phone, while New York's offence needs a held phone and Texas's covers messages. Keep the no-reading rule because of glances, not because every statute demands it [D].

## (b) What the distraction evidence says

| Finding | Source |
|---|---|
| On-road; 32 recruited, target sample 24, six excluded. Missed attention-test signals: navigation 28.7%, hands-free call 43.1%, Gemini Live 43.0-44.5%, maximum-load task 52.3% | [arXiv 2601.15034](https://arxiv.org/html/2601.15034) [P]. **Google funded it, two authors are Google staff, and it had a say in design and submission.** Only calls and multi-turn chats were significantly below the maximum-load task; single-turn chats were not |
| Same study: ~35-second single-turn chats met NHTSA's 12-second total-glance criterion (85% of drivers under it). ~2-minute multi-turn chats did not, though their average was 10.1 seconds and they met the industry's 20-second limit. Hands-free calls averaged 13.2 seconds. Drivers used the car's screen, not a mounted phone. Load did not rise over a long chat | same [P] |
| Simulator, 24 drivers: the driver's own speaking was 20-25% of the time but 40-45% of misses. In a fixed three-minute chat, shorter replies tended to raise load, "likely" by adding turns. On-screen text added glances, "but not to a critical extent". All uses met the criteria except total glance time. Three of the eight authors are from BMW | [WIVW poster, Sept 2026](https://ddi2026.org/wp-content/uploads/2026/10/DDI26_Poster_Schoemig-Nadja-Schomig.pdf) [P] |
| Voice menus: workload 2.83 with perfect recognition, 3.67 with errors. Siri (2014) 4.15, on a scale where plain driving is 1 and a maximum-load task is 5. Natural versus synthetic voice made no significant difference when reading messages aloud | [AAA Foundation 2014](https://aaafoundation.org/wp-content/uploads/2026/01/MeasuringCognitiveDistractionReport.pdf) [P] |
| Impairment lingered up to 27 seconds after the task ended | [AAA Foundation 2015](https://aaafoundation.org/research/measuring-cognitive-distraction-automobile-iii-comparison-ten-2015-vehicle-information-systems) [S] |
| Crash odds against alert, sober, undistracted driving: dialling 12.2x, texting 6.1x, reaching for the phone 4.8x, in-car touchscreen 4.6x, *talking* on a handheld phone 2.2x | [Dingus, PNAS 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4790996) [P] |
| **Hands-free crash risk is disputed.** Phone-record study of injury crashes: hands-free 3.8x (95% CI 1.8-8.0), no safer than handheld | [McEvoy, BMJ 2005](https://pubmed.ncbi.nlm.nih.gov/16012176) [P, abstract] |
| In-car video study: hands-free talking showed no increased odds | [Dingus 2019](https://www.sciencedirect.com/science/article/abs/pii/S0925753517320520) [P, abstract] |
| 3,208 people died in distraction-affected crashes in 2024 | [NHTSA](https://www.nhtsa.gov/risky-driving/distracted-driving) [P] |

**Reading it together.** The AAA figures are from 2014-15 systems and overstate today's friction. The 2026 studies agree on the core: conversation is comparable to a call, not free. In the video studies the large crash multipliers belong to hands and eyes, but phone-record studies put hands-free calls near 4x, so talking cannot be called low-risk. Remove touch and screen first, then recognition errors, then needless turns. The AAA result gives no sign that a premium voice lowers driver workload. That is one 2014 test of message reading, not of today's voices, so it is weak support for deferring ElevenLabs; cost is the better reason.

## (c) CarPlay and Android Auto

**CarPlay.** Apple's [Developer Guide of 2026-10-13](https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf) [P] has a "voice-based conversational" category from iOS 26.4 (entitlement `com.apple.developer.carplay-voice-based-conversation`). Rules:

- Voice is the primary mode on launch, and the app must "perform actions".
- The voice control template shows while voice is active. No text or images in answer to queries.
- The microphone may be used only with that template, and the audio session is held only while voice is active.
- "Never instruct people to pick up their iPhone"; every flow must work without it.
- The app must be "designed primarily to provide the specified feature", categories cannot be combined, and **"No gaming or social networking."**

The last rule is Rally's main risk: a reviewer could read partner-finding as social networking [D]. In its favour, Apple [describes the category](https://developer.apple.com/documentation/carplay/voice-based-conversation) as "perform actions and get information using voice conversations" [P]. Access is [by request](https://developer.apple.com/documentation/carplay/requesting-carplay-entitlements) [P]. As of 2026-12-18, [9to5Mac](https://9to5mac.com/2026/12/18/ai-chatbot-apps-for-carplay) lists ten apps, all from AI companies [S], but that list is not complete. **Small developers have got in:** [Synaplan](https://github.com/metadist/synaplan-apps/blob/main/docs/CARPLAY.md) documents its granted voice entitlement [P], and [Kiwi Car AI](https://apps.apple.com/us/app/kiwi-car-ai-carplay-assistant/id6758451389) and [DriveSpeak](https://apps.apple.com/us/app/car-play-ai-voice-drivespeak/id6759464063) are App Store voice apps for CarPlay on iOS 26.4 sold by named individuals [P]; that they hold this entitlement is my inference [D]. A narrow-purpose app is in too: [Home Assistant](https://companion.home-assistant.io/docs/carplay/assist) runs its home-control voice assistant in CarPlay [P]. None of these finds people.

Widgets and Live Activities can appear in CarPlay [without a CarPlay app](https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf) [P]. "Court 4, 6:30, Sam confirmed" is a legitimate glance.

**Android Auto.** The [category list](https://developer.android.com/training/cars) covers media, messaging, calling, navigation, points of interest, IoT and weather. There is no conversational category [P]. [Gemini](https://support.google.com/gemini/answer/16735982) is the assistant and can place calls [P].

## (d) The "vague word": borrow it, do not build it

| Route | Status, December 2026 | Fit |
|---|---|---|
| **"Hey Siri / Hey Google, call Rally"** (saved contact) | Works now, with no integration | **Best first step** |
| Siri Shortcut that opens the web app | [`webapp://` link](https://boblapp.uk/shortcuts) reported to work, but the user must build it and still tap the mic [S]. Siri [asks to unlock](https://support.apple.com/guide/shortcuts/run-shortcuts-with-siri-apd07c25bb38/ios) a locked phone [P] | Enthusiasts |
| App Shortcuts (native iOS) | [Phrases work without user setup](https://developer.apple.com/documentation/appintents/acceleratingappinteractionswithappintents) and must include the app name [P] | **Proper wake phrase, Phase 2** |
| Siri AI custom actions | [Developer preview](https://developer.apple.com/documentation/appintents/siri-ai-developer-preview): ignored in App Store builds; submissions open ["in the spring"](https://developer.apple.com/news/?id=gdk2umrf) [P] | Later |
| Google App Actions | ["Deprecated. No new integrations are accepted."](https://developers.google.com/assistant) Successors are [in limited preview](https://developer.android.com/blog/posts/android-intelligence-system-in-app-agents-ads) [P] | Do not build |
| Rally tool inside ChatGPT Voice | [Works with connected apps](https://help.openai.com/en/articles/20001274-chatgpt-voice), but "spoken approval is not supported" [P]. [In CarPlay](https://help.openai.com/en/articles/20001153-using-chatgpt-in-carplay) it cannot act on other apps [P] | Not a car route |

**In-app keyword spotting**

| Engine | Catch |
|---|---|
| [openWakeWord](https://github.com/dscripka/openWakeWord) | Code is Apache-2.0; bundled models are **non-commercial** (CC BY-NC-SA 4.0). Train your own [S] |
| [microWakeWord hosted models](https://microwakeword.com/license) | 150 CHF one-time commercial licence per word [P] |
| Porcupine | [Free keys disabled 2026-06-30](https://github.com/Picovoice/porcupine/issues/1574), no free tier planned; [pricing](https://picovoice.ai/pricing/) is contact-sales [P] |

Platform limits matter more than licences:

- Android [cannot start a microphone service from the background](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start) [P]. The low-power hotword path is [restricted to bundled apps](https://source.android.com/docs/automotive/voice/voice_interaction_guide/app_development) [P, automotive page].
- Apple requires background services to serve their [intended purpose](https://developer.apple.com/app-store/review/guidelines/) (2.5.4), a clear recording indication (2.5.14), and no rapid battery drain (2.4.2) [P].
- One developer measured [6 percentage points of battery per hour](https://github.com/NickMonrad/kernel-ai-assistant/issues/1142) with openWakeWord on a Galaxy S21, with no control run. [Another claims about 3% a day](https://github.com/alfiedennen/mr-graves/blob/main/docs/how-it-works.md) on a Pixel 6 [S]. Treat battery cost as unknown.

## (e) What a web app can do in the car

| Capability | iOS Home Screen app | Android Chrome |
|---|---|---|
| Voice, foreground, screen on | Yes | Yes |
| Voice after lock or app switch | [Mic lost](https://bugs.webkit.org/show_bug.cgi?id=239602) (open bug; last comments 2023) [P] | [Mic lost after seconds to two minutes](https://github.com/jech/galene/issues/342) (Oct 2026 report); [same in 2024](https://issues.chromium.org/issues/331092194) [S] |
| Microphone permission | [Prompt can repeat every launch](https://bugs.webkit.org/show_bug.cgi?id=327237) (open, Oct 2026) [P] | Not verified |
| CarPlay / Android Auto | None [D] | None [D] |
| Start by voice | User-built Shortcut plus a tap | Not verified |

Opening Google Maps ends the Rally conversation. That alone rules the web app out as the main car surface.

## The phone-number route

[Twilio US prices](https://www.twilio.com/en-us/voice/pricing/us) [P]: $0.0085/min inbound, $0.0044/min to stream audio to your own server, $1.15/month per number.

- Per minute: 0.0085 + 0.0044 = **$0.0129** [D].
- Assumed 100 players x 4 calls x 3 minutes = 1,200 min: $15.48 + $1.15 = **$16.63/month**, before speech and language models [D].

It works on every phone and in any car with Bluetooth calling, and it survives screen lock and navigation. Weaknesses: no screen, narrower phone audio that may hurt name recognition (untested), and **caller ID can be forged**. Treat it as a hint, never as authentication: the line may read general facts and create drafts, but must not reveal another player's location or contact details.

## Where this contradicts or extends the corpus

1. **"Never a wake word" (ADR-033, Q5) is too broad.** It conflicts with the founder's request for "a vague word". Narrow it to: *never our own always-on listener; Siri and Google invocation is fine.* File 11's advice against in-app hotwords stands, now with licence reasons.
2. **"Voice proposes, a tap commits" (Q4) fails in a car.** The commit tap demands hands and eyes, and CarPlay forbids sending people to the phone. While driving: voice proposes, speech *holds*, and the tap comes when parked.
3. **The drive-home rematch moment is feasible, but not on the web app.** The corpus never tested that pairing.
4. **File 11 has no car content.** CarPlay's voice category, the App Actions deprecation, Porcupine's change and the phone-number option are all new here.
5. **Unchanged:** do not request iOS background audio; keep one speaker per session.

## What this means for Rally

### Safe-driving interaction contract

| # | Rule | Basis |
|---|---|---|
| 1 | Start with one tap on a mounted phone, a steering-wheel button or the phone's assistant. Prompt setup before moving | CA law |
| 2 | Audio only. Screen goes dark: no cards, map or transcript | Glance data; Georgia's reading ban |
| 3 | Never say "look at" or "tap" | Apple rule; crash odds |
| 4 | One question at a time, two options at most. Complete answers rather than clipped ones, so there are fewer turns | WIVW (suggestive: fixed-length chats) |
| 5 | Aim to finish within about 35 seconds; offer to stop at 90 (the 90 is my design choice) | arXiv study's glance result, not its load result |
| 6 | Ask yes/no or pick-one. The driver's own speech is the costly part | WIVW |
| 7 | After two misrecognitions: "I'll save this for when you're parked," and end | AAA error result |
| 8 | Speech may set availability, or save a rematch or partner choice as a **draft**. Sending invites, cancelling, paying, disputing a rating and reporting safety issues wait for a parked tap | Error cost |
| 9 | "Stop", or silence, closes the microphone with a sound | Apple 2.5.14 |
| 10 | Never speak another player's address or phone number | Passengers; forged caller ID |
| 11 | No driving mode for under-18s. Say "hands-free", never "safe" | CA 23124; evidence |

Example: "Two regulars near your level are free Saturday morning. Sam at nine, or Priya at ten?" / "Sam." / "Saved. I'll have the invite ready when you're parked. Bye."

### Phased path

| Phase | Build | Gate to continue |
|---|---|---|
| **1** | Web app, tap to talk, foreground, for parked and courtside use. No driving claims | Voice completes the find-a-partner task |
| **1b** | One phone number using the same server tools, drafts only. Invite 10-20 players to save "Rally" as a contact | Do they call from the car more than once? |
| **2** | Thin native iOS app: App Shortcuts, widget, Live Activity. Android: foreground session, notifications | Repeat car use from 1b |
| **3** | Request the CarPlay voice entitlement. Add Siri AI and Google routes when generally open | Apple's answer; do not plan revenue on it |
| **Never** | Own always-on wake word; Google App Actions | |

**Decision for the founder:** approve the narrowed wake-word rule and the "speech holds, tap sends" rule. Both amend ADR-033.

## Unknown

- CarPlay voice approval criteria, rejection rate or waiting time: not found. Whether Apple treats partner-finding as social networking: not found.
- Reliability of App Shortcuts inside CarPlay: needs a real device.
- How many Rally players would use it while driving: no evidence. Phase 1b exists to find out.
- Crash data for conversational AI at the wheel: not found; only workload and glance studies. Evidence on hands-free calls conflicts (section b).
- Controlled battery cost of keyword spotting, and Porcupine's current price: not found.
- Recording-consent position of a phone line using vendor transcription: needs counsel.
- Full list of Texas city ordinances: not compiled. A city that bans even hands-free use would defeat the Texas "yes". The Justia copies are the 2025 edition (GA; TX 545.4251, 545.4252, 545.424) and the 2024 edition (TX 545.425). The NY 1225-d copy I could open was captured in October 2025. None was checked against session laws for December 2026.
- Accuracy of open-source speech recognition on phone-line audio in a moving car: untested.

## Verification

Second pass on 2026-12-22 by a reviewer trying to refute the memo. Sources were reopened, not taken from the first draft.

| ID | Checked | Outcome |
|---|---|---|
| D1 | CA VEH 23123.5 | Confirmed. The tap must activate or deactivate a function |
| D2 | TX 545.4251, 545.425 | Confirmed, with scope added: the ban covers messages to another person; 545.425 itself binds only school zones and buses. 545.4251 is now the 2025 edition |
| D3 | FL 316.305, 316.306 (2026) | Confirmed. Work-zone rule needs crews present |
| D4 | GA 40-6-241 (2025) | Confirmed |
| D5 | NY VAT 1225-c, 1225-d | **Corrected.** Offence is wider than viewing or composing, and the "hand may start it" wording covers phone calls, not app sessions |
| D6 | D1-D5 plus TX 545.4252 | **Corrected.** Limited to adult, non-commercial drivers with the app already open; Texas cities may be stricter. Still an interpretation |
| D8 | CA VEH 23124 | Confirmed. TX 545.424 now opened too |
| D10 | arXiv 2601.15034v1 | **Corrected.** All five miss rates match. 32 is the number recruited, not analysed; single-turn chat was not significantly easier than the maximum-load task |
| D11 | Same | Confirmed. The test is "85% of drivers under 12 seconds", and hands-free calls averaged more than 12 |
| D12 | WIVW/BMW poster | **Corrected.** Speech figures match. The short-reply effect is a tendency in fixed three-minute chats, with a proposed cause |
| D13 | AAA Foundation 2014 | Confirmed. The step from this to "defer ElevenLabs" was too strong and is softened |
| D15 | Dingus 2016; McEvoy 2005 and Dingus 2019 abstracts | **Corrected.** The four odds match, but the memo left out evidence that hands-free calls raise crash risk about fourfold |
| D16 | Apple guide 2026-10-13; request page | Confirmed. "Only major vendors approved" was **wrong** and is replaced |
| D17 | Same guide, page 5 | Confirmed as quoted. The risk to Rally remains an inference |

Also checked: the People v. Porter opinion (upgraded to [P], limited to held phones), the earphone rules in CA, NY and FL, and the phone-line sum (1,200 x $0.0129 + $1.15 = $16.63). **Not rechecked:** Twilio's price page, sections (d) and (e), the GHSA count, the NHTSA death figure and the AAA 2015 "27 seconds".
