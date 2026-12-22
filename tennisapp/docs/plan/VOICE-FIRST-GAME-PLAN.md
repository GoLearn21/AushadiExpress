# Rally, voice first: the game plan

**2026-12-22.** Decisions: ADR-037 (voice) and ADR-038 (commitment grade). Evidence: `research/19` to `28`, each
checked by a second reader that corrected about 40% of the claims it tested. Use the corrected files.

## 1. The answer

- **The need is real; "voice partner finder" is not the niche.** The niche is *a match that actually happens,
  in one local cluster of courts*. Voice is the easiest way in, not the reason people stay.
- **It can be a good solo business, not yet a salary.** Voice is cheap. Finding players and handling their
  problems is what costs.
- **We can build the voice for free** with open-source models, and a first version runs today.
- **Do not build it all next.** Test it on real phones, then with one real group of players.

## 2. Is the niche true?

| Question | What we found |
|---|---|
| Are there enough players? | 27.3M Americans played in 2025; 14.5M play 10 or more times a year and make up 93% of all play |
| Is finding a partner a real problem? | 34% of lapsed players blamed having no one to play with (2017). Among active Florida league players in 2026 it was 16%. No current national figure exists |
| What does it look like up close? | San Francisco's tennis Slack: 1,094 requests in a year, 30% visibly answered, by only 156 people, half of those within about 2 h 23 m |
| Does anyone already do this? | Many try. Swingerz is the closest copy, with one rating. Hey Courtney answers phones for clubs at $249 to $600 a month. OpenSpot and others show commitment scores |
| Who is the real threat? | ChatGPT's own voice mode, which already works in cars. It has no local players and no show-up record. That is what we must own |

**So:** the scarce thing is people who *answer*. Rally opens by reading you the ask that is waiting for you.

## 3. What we are building

One screen. A tennis ball on a clay court. Tap it and talk; the seam moves with your voice.

| You say | Rally does |
|---|---|
| *(just open it)* | "Hi. Sam wants to play Thursday at six in the evening, Oak Hill Park. Can you make it?" |
| "Find me a match Saturday morning" | One person, the level gap, distance, time and court, then "Shall I ask?" |
| "Are they reliable?" | "Maya has our Reliable mark, with 14 matches played on Rally." |
| "Someone else" / "yes, but Sunday" | The next best person, or the same search on Sunday |
| "I won six four, six three" | Reads it back, then sends it. It counts when both agree |
| "I can't make it" | Says what it costs you, then waits for the words "cancel it" |
| "How am I doing?" | Your own full record, which only you can see |
| "I'm driving" | Black screen, voice only, tap anywhere. Nothing is sent; saved items come back one at a time once you're parked |
| "Invite a friend" | A message for you to send yourself |

It never makes up a fact. If it doesn't know, it says "I don't have that."

**Starting by voice.** I read your "vague word" two ways, and both are covered. *Loose, natural speech* is understood
already. *A wake word* comes from the phone, not from us: "Hey Siri, call Rally" with a phone number, then a Siri
shortcut in the iPhone app. Listening all the time ourselves would drain batteries, worry people, and phones block it.

**Commitment grade.** One earned mark, *Reliable*, after five good results with three different people. Everyone else
shows how many matches they have played. Misses stay private. Two no-shows in a year pause a player.

## 4. The open-source stack

| Job | Choice | Licence | Cost | If it fails |
|---|---|---|---|---|
| Listening, prototype | Moonshine, on the phone (running now) | MIT | $0, and speech never leaves the phone | Typing and tapping |
| Listening, pilot | Whisper turbo, open source, hosted at Groq | MIT | about $0.04 an hour | A second host of the same model |
| Understanding | Our own parser, plain code | ours | $0 | gpt-oss-20b fills in the blanks (Apache-2.0), about $0.001 a session |
| Deciding | Our matcher, plain code | ours | $0 | nothing: a model never decides |
| Speaking | Phonon 31M, clips made in advance where possible | Apache-2.0 | about $0 | the phone's own voice |
| App, data | Vercel and Supabase | | your existing plans | |

At 10,000 players the open stack costs roughly $80 to $330 a month, against $4,800 or more for ElevenLabs Agents.

**Why not keep listening on the phone for the pilot?** The package we use is no longer maintained, its engine has a reported
multi-gigabyte memory problem in Safari, and Safari deletes the 50 MB download after seven idle days. Ticket 28
decides on real phones. If it passes there, listening costs nothing and stays private, and the switch is one file.

**Avoid:** Kokoro in the iPhone browser (it crashed or never finished in the reports found), Piper (GPL), the other Phonon sizes
(non-commercial), and iPhone Safari's own speech recognition (goes deaf after one use on iOS 27; a fix is coming).

## 5. The steps, and what stops us

Each step has a pass mark. If it fails, stop and rethink; don't push on. The four that matter most: the
one-day phone test (28), about 200 real requests with no refusal ever taken as a yes (31), the invite test with at
least 60 people plus 20 club calls (field kit), and voice against tapping in the pilot (below).

| # | Step | Ticket | Pass mark |
|---|---|---|---|
| 0 | **Talk to people, no code.** 20 club calls and the invite test | field kit | 5 clubs say yes; stop if the invite rate is clearly under 12% |
| 1 | **One day with real phones.** Two iPhones, a Pixel, a Galaxy; court noise, a parked car, earbuds | 28 | Final words within 1 s, no crash in ten turns, right name in the top two 9 times in 10 |
| 2 | **Make it real.** Sign-in, real players, real asks behind the same screen | 27, 29, 33 | A stranger books a match without help |
| 3 | **Give it a voice.** Blind test of open voices with 10 players, then clips | 30 | Players prefer it to the phone's own voice |
| 4 | **One group, one club.** Weekly session you attend; match by hand where needed | field kit | 60 players in; 80% of agreed matches happen; 18% would pay $29 a season |
| 5 | **Learn how they talk.** Collect consented phrases; add the small model only where the parser fails | 31 | 95% of ordinary requests right; no wrong day ever acted on |
| 6 | **The phone number.** "Hey Siri, call Rally" | 32 | 1 in 4 weekly users calls twice |
| 7 | **iPhone app with Siri** and Apple's free on-device listening | 25, 34 | Approved by Apple |
| Later | Phone on a tripod, video analysis | 35, backlog | Only after step 4 passes |

**The voice bet itself:** if fewer than a third of pilot players use voice in their second week, keep the same
screen and cards and stop investing in voice.

## 6. The business

- **Free:** talking, searching, answering, confirming, the Reliable mark, inviting. Never charge someone to answer.
- **Paid:** nothing until about 150 active players. Then a season pass, about $29. Later, tools for clubs.
- **Before charging,** have a lawyer check whether dating and social-referral laws apply (California Civil Code 1694, New
  York General Business Law 394-c). They cover paid introductions and may require contract and refund terms.
- **Attend sessions a club hosts; don't host your own** until a lawyer and an insurer agree.
- **A salary** (about $79,000 profit) needs roughly 1,400 to 1,500 paying players a year. The closest comparable, Rival Tennis
  Ladder, had 1,224 active players in its five largest cities after five years. Plan on year three at the earliest.
- **What decides it is support time.** At two minutes per player a month one person can carry it. At the
  17 minutes estimated for an earlier design, they can't. Every feature has to earn its support cost.
- **Budget:** about $2,900 for the first six months, of which about $390 is software.
- **Month 12:** under 300 paying players and no paying club means keep it as a hobby.

## 7. ElevenLabs, later

The startup grant is real: 33 million characters over 12 months, under 25 employees, no investors needed. Reasons to
wait: you get one application per company, the clock starts on approval, and it asks for a live paid product.

**Apply when** you have a live site on your own domain, an email on it, your LinkedIn showing the company, paying players, and
numbers for voice sessions, matches booked and matches played. Take **only the voice**, never their agents, so the brain
stays ours. Switching later means re-rendering our phrases, a few dollars. **Before that**, LiveKit and Deepgram
have programmes open to unfunded solo founders. Details: `research/25`.

## 8. What only you can do

1. **Rename it.** "Rally Matchmaking" is a live US app that finds tennis partners, UTR's chat assistant is also called
   Rally, and a "RALLY" trademark application for sports apps was filed in 2025. Pick a name that is easy to say to
   Siri, then have it searched properly. Do this first: registering to send text messages needs the final name and can
   take two to three weeks (about $4.50 plus $15 once, then about $2 a month).
2. **Make the 20 club calls** (`field/INVITE-TEST-FIELD-KIT.md` §7).
3. **Your numbers.** You said the manual version is working. How many players, matches and no-shows?
4. **A lawyer's hour** on recording consent, pausing players, and driving wording, before strangers use it.

## 9. What is proven and what is not

**Proven here:** the conversation, grade and matcher are covered by automated tests, including 373 awkward phrases, with nothing
sent unless the words clearly asked for it. The screen runs. Synthetic speech was heard, understood and answered in a desktop
browser with nothing sent to another server.

**Not proven:** any real phone, any human voice (the test voices are synthetic and were often misheard), any noise, any real player.
Step 1 exists because of this.
