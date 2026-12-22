# Release Notes

## 2026-12-22: Voice first

**New.** A Talk screen: tap the ball and speak. Finds one person, says who is waiting for you, takes scores, saves free
time, cancels, and shows your own record. Driving mode. Every spoken action can be tapped or typed. Open-source
speech recognition runs in the browser; no sound leaves the device. Players are made up for now.

**Reworked after two independent reviews.** The first version could take "not yet" as a yes, act on an answer to an earlier question, and stop
listening for good after one failed download. All fixed and covered by tests. Also new: saved items come back
one at a time, a ticket when both players have said yes, a landscape layout, an End button, and larger type.

**Decided.** ADR-037 (voice is the front door, replacing ADR-033) and ADR-038 (the commitment grade).

**Researched.** `research/19` to `28`: niche, behaviour, driving, open-source listening, speaking and pipeline, ElevenLabs,
commitment evidence, solo-founder economics, web voice on phones.

**Corrected.** Tenisime is live on the US App Store with Watch scoring and an AI coach at $6.99 a month or $34.99 a year;
`research/05` and `12` said it could not be found. The PRD's "measured" concierge numbers have never been written down and should be read as
assumed. An unresolved dispute no longer counts against anyone's record. Cancelling 1 to 12 hours ahead, which had no rule, now has one.

**Not tested.** Any real phone, human voice, or outdoor noise.

## 2026-09-04 — Governor's decisions; Phase 1 platform revised

**Decided (ADR-030–033).** Backend stays TypeScript with managed Postgres/Auth; ADR-026
withdrawn after its central claim measured at ~400 lines. **Phase 1 client is a mobile web app;
native is earned at the city gate** behind a one-week CMP-versus-SwiftUI spike — this overrides
the earlier KMP-first directive for Phase 1, on evidence that did not exist when the directive was
given, and is recorded for veto. Kotlin domain retained as reference; dual-run logic ported to
TypeScript against shared fixtures. Voice: adapter and prototype only in Phase 1.

**Added.** `design/DESIGN-PHILOSOPHY.md` — binding tokens, the five moments, the copy table, the
component allowlist. `research/12`–`16`: competitive verification (Tenisime unverifiable; sixteen
competitors, none with liquidity), Gemini model verification (1.5 Flash retired eleven months;
Live API returns audio *or* structured data), the Quality Match adjudication (composite rejected;
rematch-CTA tap and in-app-originated share adopted), the KMP one-codebase reality check, and the
backend adjudication.

**Corrected.** Three earlier statements of mine: JetBrains names six CMP shared-UI adopters, not
two; iOS binary size is 110–140 MB, not 38–51; and the exit hatch is officially documented, not
our own precaution. Also: my acceptance of an advisor's Tenisime correction was unwarranted —
the claim is unverified in both directions.

**PRD v2.1.** Platform header, §5 (server-ranks rule kept as a choice rather than a constraint),
§7.2, §8.5 (quality drivers), §10 (spike moved to city gate; backend closed).

## 2026-08-27 — Governance review closed; ten defects fixed

Five panels. ADR-025–029 written. PRD v2.0. Ten defects found by running the code rather than
reading it, including an inverted Glicko-2 scale, a live attestation path using a digest with no
match id, and a placement band that was dead code. 92 tests.

## 2026-08-23–26 — Research corpus, mockups, dossier

Ten research streams, ten mockups, IC memo and response, the complete dossier.
