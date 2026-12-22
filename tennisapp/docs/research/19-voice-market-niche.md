# 19 - Is the voice niche real?

*Research date 2026-12-22. Extends [05](05-competitor-verification.md), [09](09-liquidity-and-matching.md), [11](11-realtime-voice-stack.md) and [12](12-competitive-verification-2026.md).*

**Grades.** [P] = I opened the source. [S] = search excerpt or third party. [D] = my arithmetic, shown. Company-reported numbers are marked "claimed". Nothing here was tested by installing an app or placing a call. An independent check on the same date corrected several points; see [Verification](#verification).

## Verdict

1. **The problem is real.** People who play tennis struggle to find a partner at the right level and time. The best general US percentage found is from 2017. The only 2026 figure found covers Florida league players, and it is much lower (16%).
2. **"Voice-first tennis partner finder" is not a niche.** Voice is a feature and an input channel. The niche is *reliable matches in one local cluster*.
3. **The gap is narrow and already contested.** I found no tennis-only, hands-free voice product that finds a partner and grades commitment on evidence. But each piece ships somewhere, and one racquet-sport phone agent already lists "find a partner". The name "Rally" is already used by at least two live US racquet apps.
4. **Build voice as the front door if the founder wants it, but do not bet the business on it.** Bet on answered requests and kept commitments.

## (a) Demand

| Fact (2025 data unless stated) | Figure | Grade |
|---|---|---|
| US players | 27.3M, +6% | [P] [USTA 2026 report](https://www.usta.com/content/dam/usta/2026-pdfs/2026-us-tennis-participation-report.pdf) |
| Core players (10+ times/yr) | 14.5M, 53% of players, 93% of play | [P] same |
| Played 21+ times | 3.8M + 4.0M = 7.8M | [D] same |
| Retention | 80.4%, a five-year high | [P] same |
| **Returning players** (12+ month gap, ages 6+) | **1.7M, down 26%** after 2.3M in 2024 | [P] same |
| US former players (no play in two years) citing "no one to play with" | 34%, the top answer (**2017 study**) | [P] [Racquet Sports Industry](https://www.tennisindustrymag.com/news/2018/06/new-tennis-participation-report-available-from-tia) |
| UK lapsed players, same reason | 37% (2019 deck) | [P] [LTA](https://www.tiauk.org/app/uploads/2021/03/lta-presentation-for-tia-uk-forum-compressed.pdf) |
| Florida USTA league players citing "limited people to play with" | 16%, behind weather (32%) and injury (28%) (Feb 2026 survey, 999 respondents, unweighted, median age 59) | [P] [USTA Florida](https://www.ustaflorida.com/wp-content/uploads/2026/11/2026-State-of-Florida-Tennis-Report.pdf) |
| Current US-wide partner-barrier percentage | **not found** | - |

The 34% and 16% are not comparable: one asks people who stopped, the other asks engaged league players who already have opponents.

Returning players fell in 2025, but this is **one year, not a trend**. The [previous report](https://www.usta.com/content/dam/usta/2025-pdfs/2025-usta-tennis-participation-report.pdf) had them rising 9% to 2.3M in 2024 [P]. (Its text also says the 2023 figure was 1.4M, which does not fit a 9% rise, so treat the series with care.) USTA's definition is also wider than the spec's Returner, who is an adult back after years away. So this is a reason to watch the persona, not evidence against it. The 7.8M frequent players are the larger pool either way.

**The most useful dataset is one city.** Tennis City SF, a Slack group, published [a year of partner requests](https://sf.tenniscity.org/guides/sf-tennis-2026-in-numbers) on 16 December 2026 [P]:

- 1,851 members; 272 ever asked for a game; only 156 ever answered.
- 1,094 requests, of which 329 (30%) got a visible reply or had a player join. Direct messages and emoji are not counted, so the true rate is probably higher. Software, not a person, classified the posts.
- Median reply time was 2h23m. "Today", "tonight" or "tomorrow" made up 65% of requests.
- 37% of askers asked once and stopped.
- Since a $5 yearly fee began on 17 October, 32% of new paying members asked for a game, against 4% of older members over the same two months. The publisher warns that new members are always more active, so the fee may not be the cause.
- Naming a court or time made no difference. Posts under 80 characters did better than long ones (31% vs 22%).

[D] 1,094 / 52 = **about 21 requests a week** from 1,851 members, and about 70% had no visible answer. The member count is the year-end total and includes many dormant accounts; only 457 posted publicly. **In this group, the scarce resource looks like people who answer, not a better way to ask.** Voice makes asking easier, which is the side already in surplus.

## (b) Competitors, late 2026

### Who already has an agent

| Product | What it does | Voice? | Traction |
|---|---|---|---|
| [Swingerz](https://www.swingerz.net/) (Austin) | "Swingy" takes your level, court and free hours, contacts players, schedules, follows up. Free. [P] | None claimed | [1 iOS rating](https://apps.apple.com/us/app/swingerz/id6793514887), [1+ Play downloads](https://play.google.com/store/apps/details?id=com.seesawlabs.swingerz) [P] |
| [Champfy Assist](https://www.champfy.com/whats-new/champfy-assist) | Plain-language player and court search; also an [app inside ChatGPT](https://www.champfy.com/whats-new/chatgpt-app) since June, with [Claude, Muse and Grok "coming soon"](https://www.champfy.com/ai). Finds and lists players; it does not contact or schedule them. Free, account needed. [P] | Typed; no voice mentioned | Not found |
| [Hey Courtney](https://heycourtney.ai/) (CourtsApp) | Racquet-sport agent by **phone**, text and web; player list includes "Find a partner". [Facilities pay $249, $450 or $600/mo](https://heycourtney.ai/facilities) by number of channels. Also a [ChatGPT plugin](https://chatgpt.com/plugins/plugin_asdk_app_69c2eac29cb48191bc7130dc309935c3), described only as court booking. [P] | **Yes** | Partner finding is **advertised, not demonstrated**: every worked example is court booking, and in a [June 2026 podcast](https://techtalksnetwork.com/podcast/startup-builders-backers/episode/the-expedia-of-racquet-sports-thestartup-opportunity-hidden-in-a-fragmented-industry) the founder described it in the future tense [S] |
| [UTR "Rally"](https://support.universaltennis.com/en/support/solutions/articles/9000275598-what-is-rally-) | Subscriber chatbot on ratings and match history. [P] | Typed | No partner matching found |
| [Playtomic assistant](https://playerhelp.playtomic.com/hc/en-gb/articles/35606814522129) | WhatsApp booking and open matches, tennis included. [P, cached Feb 2026] | Text | About 60% of US padel clubs, [claimed](https://floridatennis.com/blogs/padel-news/playtomic-sees-major-opportunity-as-padel-continues-to-grow-across-the-u-s) [S] |
| [Padel Agent](https://padelagent.app/) (Miami) | WhatsApp matching with a level-confidence percentage. Free. [P] | Text | 1,800 players, claimed |
| [MatchGenie](https://www.matchgenie.ai/workflow) | Voice match logging "while driving home". [P] | Yes, logging only | Not found |

**Swingerz is the nearest agent-style copy of this concept.** Its store pages show almost no traction yet, which proves neither demand nor failure.

**The nearest app by name and job is [Rally Matchmaking](https://apps.apple.com/us/app/rally-matchmaking/id6761449155)**, which the first draft missed. It finds nearby tennis players by level and sends instant match requests. It has 88 US ratings at 4.5 and costs $4.99 a month or $34.99 for life [P]. Its [site](https://www.rallymatchmaking.com/) claims 10,000+ players, but the newest item in its "live activity" feed was 64 days old when checked [P].

**General assistants are the larger threat.** [ChatGPT Voice](https://help.openai.com/en/articles/20001274-chatgpt-voice) can now use plugins and connected apps, and [works in CarPlay](https://help.openai.com/en/articles/20001153-using-chatgpt-in-carplay) on all plans [P]. CarPlay needs an iPhone on iOS 26.4 or later. Two limits matter: approvals must be tapped on screen (spoken approval is not supported), and CarPlay mode has no live location. OpenAI does not say whether plugins work inside CarPlay. Champfy *may* therefore already be reachable by voice; I did not verify it.

### Everyone else

| Product | Status |
|---|---|
| USTA | **Now in this market.** The [USTA Flex Hitting Partner Program](https://customercare.usta.com/hc/en-us/articles/47489668810900-What-Is-The-USTA-Flex-Hitting-Partner-Program) introduces one similar-level nearby player on the first of each month; page updated 2 November 2026, launch date not found. [Eastern](https://www.usta.com/en/home/play/adult-tennis/programs/eastern/flex-leagues.html) still calls it a beta [P]. Eastern [flex flights cost $35](https://www.usta.com/en/home/play/adult-tennis/programs/eastern/flex-leagues.html) [S]. Android app about [250 installs in 30 days](https://www.appbrain.com/app/usta-flex/com.scalasports.scala.usta) [S, modelled]. No agent found. |
| TennisPAL | iOS 4.6 from 2.1K ratings, $4.99/mo [P]. Android about 170 installs in 30 days, 3.76 stars [S, AppBrain]. Alive, not growing visibly. |
| PlayYourCourt | iOS 4.1 from 1.3K; last version seen was December 2025 [P, cached September]. |
| Tenisime | Live on the [US App Store](https://apps.apple.com/us/app/tenisime-ai-tennis-coach/id6758010168) with Watch scoring, AI coach and matching; $6.99/mo or $34.99/yr [P]. Activity looks Polish. |
| Break the Love | Now [Break Sports](https://break-sports.com/): drop-in socials, 360,000 players in 20 cities, claimed [S]. Shows a move toward events. |
| Rival | [Tennis ladder](https://tennis-ladder.com/), 12,000+ players in 12+ cities, claimed [S]. |
| Pickleheads | [Connector for Claude and ChatGPT](https://www.pickleheads.com/guides/mcp), can create sessions and report no-shows [P]. Ran [free for three years](https://schematichq.com/case-studies/how-pickleheads-turned-a-free-app-into-usage-based-revenue) before charging [P]. |
| Playo | India-centred; no US presence or voice agent found [S]. |
| Kourts | Bought by Playtomic in 2021 [S]; not a live competitor. |
| Spond | No voice agent evidence found; lightly searched. |

**Commitment grades are not unique, but the tennis versions are unproven.** [OpenSpot](https://www.opnspt.com/) scores players 0-100 and alerts reliable ones first (first Android release 28 November 2026, [0+ downloads](https://play.google.com/store/apps/details?id=com.opnspt.openspot)). [TennisBFF](https://tennisbff.com/) shows show-up and punctuality percentages ([10+ Play downloads](https://play.google.com/store/apps/details?id=com.tennisbff.app)). [PlayPaired](http://playpaired.com/) removes a player from a round after three strikes (beta, one area of Georgia, free now and $9.99/mo later). [Playtomic](https://playerhelp.playtomic.com/hc/en-gb/articles/43240624037393) can charge a no-show, but only after another player reports it and only for shares it refunds to those who paid online [all P]. The idea is copied; nobody was found showing at scale that it works for tennis. The complaint persists: a mid-2026 [r/10s thread](https://www.reddit.com/r/10s/comments/1vaw6wk/) says partner apps are "full of no-shows" and inflated self-ratings [S, one anecdote].

I found no confirmed 2026 US tennis partner-app shutdown and no large raise.

## (c) What happened to matchmaking agents

| Product | Interface | Outcome |
|---|---|---|
| Sitch | AI chat matchmaker | [Closing at year end](https://www.businessinsider.com/ai-matchmaking-dating-app-sitch-shutting-down-a16z-2026-12): 35,000+ members, [$9M raised](https://www.inc.com/victoria-salves/dating-app-raised-9-million-dollars-not-enough-to-survive-sitch/91457799), $90 for three matches, then [subscriptions from March 2026](https://thetopvoices.com/story/sitch-ai-dating-app-shuts-down), then free [S]. No reason given in the user notice, as reported. |
| Known | **Voice-first** | [$9.7M raised](https://techcrunch.com/2025/12/19/known-uses-voice-ai-to-help-you-go-on-more-in-person-dates), 26-minute average voice onboarding. By May, about 7,000 beta users and [a $15 fee on commitment](https://sfist.com/2026/05/06/new-ai-dating-app-out-of-sf-says-half-its-matches-say-yes-to-real-dates/) to deter no-shows [P, claimed]. **In December its own site says it is ["free right now"](https://known.com/matchmaker/cost), then $15 a date** [P]. |
| Boardy | **Voice calls** | 237,000 people, about 20% of introductions useful; [version 2.0 moved to iMessage](https://www.eomag.io/article/boardy-launching) [P, claimed]. |
| Amata | Chat | About 2,000 dates a month, [$20 per date; two straight cancellations block you temporarily](https://www.axios.com/2026/05/14/ai-matchmaker-online-dating-tech) [P, claimed]. Its [terms](https://www.amata.ai/tos) pause new introductions for "seven (5) days" (their typo) and also sell a subscription with unlimited dates [P]. Other reports put the price at $16 [S]. |
| Overtone | Voice-forward | [Live in New York, iPhone only](https://overto.ne/all-you-need-is-less) [P]; no outcomes yet. |

**The pattern:** the voice pioneer moved toward messaging, a funded matchmaker closed with 35,000 members spread over [five cities](https://bedrocknews.com/article/businessinsider/e2165a5dbb354885) [S], and two live products were built to charge at the moment of *commitment*, not for conversation. Only Amata was confirmed as charging now; Known has waived its fee. Sitch also sold introductions and closed. So commitment pricing is a lead, not proof. Long voice onboarding suits dating; tennis needs a level, a place and a time.

## (d) Niche, feature or channel?

| Survey | Finding |
|---|---|
| [Menlo / Morning Consult](https://menlovc.com/perspective/2026-the-state-of-consumer-ai), July 2026, n=5,067 [P] | 46% of AI users speak at least sometimes; voice is primary for 19%. Speech is used "mostly to produce text". |
| [Epoch / Ipsos](https://www.ipsos.com/sites/default/files/ct/news/documents/2026-04/Topline_Epoch%20AI%20-%20Ipsos%20National%20AI%20Usage%20Survey_0.pdf), March 2026, n=1,032 [S] | 75% typed; 15% had held a voice conversation. |
| [OpenAI](https://www.cmswire.com/digital-experience/chatgpt-search-volume-gains-on-google-openais-consumer-lead-says/), November 2026 [P, claimed] | 250M of 1.2B weekly users use voice input, dictation included. [D] = 21%. |

| Test | Result |
|---|---|
| **Niche?** A distinct group with a need only voice meets | **No.** No evidence tennis players seek voice. A majority of AI users never speak to it. |
| **Feature?** Improves a job people already have | **Yes.** Best for short moments: "Thursday after six, near home", "yes, I'll play", "we won 6-4 6-3". |
| **Channel?** A way to reach users | **Partly.** ChatGPT Voice and phone numbers are channels, but others own them and competitors are on them. |
| **Moat?** | **No.** Voice models are rentable by anyone. |

## Where this contradicts the corpus

| Corpus says | Evidence now |
|---|---|
| 05 and 12: Tenisime has no App Store listing; features and price unverified | Listing, Watch and coach features, and both prices confirmed [P] |
| 12: no new USTA matchmaking launch | Hitting-partner programme and player browser are live and marked "new for 2026" [P]. Memo 12 covers the player browser but not the monthly programme, which the complete dossier and the seed review memo already mention. |
| 12: sixteen-plus apps ship similar matching; no conversational agents mentioned | At least three racquet agents advertise partner finding: Swingerz, Champfy, Courtney [P] |
| 12: Rival not found | Exists as a tennis ladder [S] |
| 01: Break the Love, 120K+ users, $2.5M seed | Rebranded; 360,000 claimed; [PitchBook](https://content.pitchbook.com/profiles/company/315071-02) shows $13.98M raised [S] |
| 05: TennisPAL about 280 Android installs in 30 days, 3.97 stars | About 170 and 3.76 [S] |
| 09: assumes 40% accept an offer and 50% want a game in a given week | Unproven and probably optimistic. SF shows about 21 requests a week from 1,851 members, or at most 21 / 457 = 4.6% a week even among those who posted publicly [D]. Public posts are not curated offers, so this is a warning, not a refutation. |
| PRODUCT-CONCEPT: the concierge is named "Rally" | Heavily used already. **Live US apps:** [Rally Matchmaking](https://apps.apple.com/us/app/rally-matchmaking/id6761449155) (finds tennis partners) and [Rally Racquet Sports](https://apps.apple.com/us/app/rally-racquet-sports/id6757131090) (leagues, 95 ratings), whose owner [bought Tenniscores](https://www.lovetorally.com/about) in July 2026 and claims 1M+ players. UTR's tennis chatbot is "Rally". [playonrally.com](https://playonrally.com/en) is a pre-launch partner app with a trust score; its examples are in Warsaw [all P]. An apparently separate Minnesota company [applied for RALLY](https://uspto.report/TM/99379085) in September 2025 for sports-organizing apps [S; current status not confirmed] |
| ADR-036, HANDOFF: "Rally Tennis" as store title, trademark search pending | Adding "Tennis" does not separate it from a live app called Rally whose subtitle is "Find Tennis Players" [P, my judgement] |

The corpus's central finding **holds**: local liquidity is the constraint, not features.

## What this means for Rally

1. **Position on the outcome.** Say "a reliable match this week", not "the first AI or voice tennis app". The second claim is false.
2. **Make voice the front door, not the only door.** One large talk button, with every action also possible by tap and text. Keep turns short; do not build a long interview.
3. **Point voice at the scarce side.** Let players *answer* hands-free: "Sam, 3.5, Thursday at six, ten minutes away. Want it?" That attacks the 70% with no visible reply. Asking by voice is second.
4. **Make commitment evidence, not a badge.** Use confirmed, showed up, cancelled late and both-sides-attested results. Show the count behind the grade, and say "new" when there is too little history.
5. **Keep the matching service separate from the interface.** The same actions can then serve the app and, later, a ChatGPT connector.
6. **Resolve the scope conflict.** The Phase 1 spec makes no voice surface reachable by a player. The founder now wants voice at the centre. That needs an explicit decision, not drift. The smallest honest version is tap-to-talk for *ask*, *answer* and *confirm*.
7. **Do not count on early subscriptions.** Text agents are free. Observed prices are small: $5 a year in SF (rising to $10 on 1 January), where [70 people paid in the first two months](https://sf.tenniscity.org/guides/sf-tennis-2026-in-numbers); $35 per USTA flight; $5-7 a month for apps. [D] 70 x $5 = $350. A paid season or a commitment deposit is a better first test than a voice subscription, though the dating evidence for deposits is weaker than first written. A solo founder can run this cheaply; it is not yet shown to pay a salary.
8. **Plan on a different name.** This is now the most urgent finding here. A live US app called Rally already finds tennis partners, and three other racquet products use the word. Choose alternatives before any brand, store or domain spending, and have a trademark professional clear them. Only they can say whether "Rally" is legally blocked.
9. **Choose the cluster knowing Swingerz is live in Austin.** That argues for checking its real activity there, not automatically avoiding the city.

**Proposed test (thresholds are my judgement, not sourced).** In one cluster, give every player both voice and tap for six weeks. Keep investing in voice if at least 30% of active players use it in week four *and* voice users answer invitations faster. If under 15% do, keep it as a convenience and stop building. In either case, judge the business on requests filled, time to answer and show-up rate, never on voice minutes.

## Unknown

- Current US-wide share of players blocked by lack of a partner: **not found** (Florida league players: 16%). The USTA survey behind that figure was national, so its full results may exist; they were not found. Ask it in the pilot sign-up.
- Whether Hey Courtney really finds *tennis* partners by phone. One test call would settle it.
- Whether any plugin works in ChatGPT's CarPlay mode, whether Champfy works inside ChatGPT Voice, and user counts for Champfy and Swingerz.
- Voice versus text effect on match fill or show-up: no controlled evidence found.
- How many tennis players would arrange matches while driving: not found.
- Why Sitch closed; the company gave no reason.
- National participation in USTA's hitting-partner programme: not found.
- PlayYourCourt and Spond AI plans: not found.
- AppBrain figures are modelled and Android-only; treat them as direction, not counts.

## Verification

*Checked 2026-12-22 by a second reviewer trying to refute the claims. Pages were read through a fetch service that sometimes returns a copy a few days or weeks old. No app was installed and no call was placed.*

| Claim | Outcome |
|---|---|
| US participation: 27.3M, 14.5M core, 93% of play, 80.4% retention | **Confirmed** in the USTA PDF. Flows add up: 20.7 + 1.7 + 4.9 = 27.3M. |
| Returners are a shrinking inflow | **Corrected.** The 26% fall is right, but it is one year after a 9% rise, and USTA's definition is wider than the persona's. |
| 34% partner barrier is the latest figure | **Corrected.** The 2017 figure is right. A February 2026 Florida league figure exists: 16%. |
| San Francisco reply data | **Confirmed.** The 329 also counts players who joined, not only written replies. |
| About 21 requests a week; corpus 09 looks optimistic | **Confirmed** as arithmetic and as a warning. The member count includes dormant accounts. |
| Swingerz | **Confirmed** on its site and both stores. "No traction" means store counts only. |
| Hey Courtney | **Confirmed** that it lists partner finding and has a phone line. Downgraded to "advertised, not demonstrated". |
| Champfy | **Confirmed.** Free and typed; more AI apps are announced. |
| ChatGPT Voice and CarPlay | **Confirmed** on both help pages. Plugin support inside CarPlay is not stated. |
| USTA Hitting Partner Program | **Confirmed.** Still labelled a beta by one section. The contradiction is with memo 12 only. |
| Reliability scoring is not unique | **Confirmed**, with a limit: the three tennis products are new or tiny, and Playtomic's charge depends on a report. |
| "Rally" naming conflict | **Corrected: worse than stated.** Two live US apps were missed, one doing the same job. |
| Sitch closing | **Confirmed from excerpts and secondary reports only.** The full Business Insider and Inc. articles could not be opened. |
| Known $15 and Amata $20 at commitment | **Corrected.** Known says it is free right now. Amata's block is temporary, and its price is reported as $16 to $20. |

Not rechecked: the AppBrain figures, Tenisime, Break Sports, Pickleheads, Boardy, Overtone, the UK 37% figure and the three voice-usage surveys. Their grades are the original author's.
