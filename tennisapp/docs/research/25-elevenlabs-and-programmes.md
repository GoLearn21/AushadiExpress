# Research Stream 25 — ElevenLabs grant, pricing, terms, and stackable startup programmes

**Date:** 2026-12-22. **Extends:** `11-realtime-voice-stack.md` (2026-08-27).
**Grades:** PRIMARY = vendor's own page opened. SECONDARY = third party or search excerpt. DERIVED = arithmetic shown.
**Method limit:** vendor pages were read through a fetch service that returned copies dated 2026-11-01 to 2026-12-22. Re-open any page before signing or paying.
**Verified:** a second pass re-opened the sources on 2026-12-22 and corrected this memo. See "Verification" at the end.

## Bottom line

1. **The ElevenLabs grant is real, needs no VC, and fits a solo founder, but it is small.** It covers roughly 170 to 285 monthly users for a year on the full agent platform, at the corpus's usage assumption. The range exists because ElevenLabs' own figures disagree (§2).
2. **Two rivals look better on paper.** LiveKit offers $23K of benefits to unfunded startups and its agent framework is open source. Cartesia's grant works out to about 1.7 to 2.9 times the agent minutes.
3. **Do not apply to ElevenLabs yet.** It wants a monetised product with a clear voice use case. The current Phase 1 spec has no player-reachable voice, so an honest application today would be weak.
4. **Credits are not what makes the pilot affordable.** The corpus puts 100 users at $14–165/month for any voice option. Three applications are worth the time; ten are not.

## 1. The grant

Current name: **ElevenLabs Startup Grants** (also "Grants Program").

| Item | Fact | Grade |
|---|---|---|
| Amount | [33,000,000 characters, "over 680 hours of Agents usage", "$5,500+ in value"; Scale plan](https://elevenlabs.io/startup-grants) | PRIMARY |
| Duration | 12 months [from approval; unused credits expire](https://form.feathery.io/to/N5SXM9) | PRIMARY |
| Eligibility | [Under 25 employees, valid business email, business or monetisation strategy, long-term product](https://elevenlabs.io/startup-grants) | PRIMARY |
| Excluded | [Agencies, consultancies, SMBs, one-off projects, products for "children aged 18 or under", existing enterprise customers](https://elevenlabs.io/startup-grants) | PRIMARY |
| VC required? | No funding requirement appears on the page or in the terms. One recipient [applied as "Not yet raised"](https://ikihealing.com/en/founders/elevenlabs-grant-va-nhung-an-tinh.html) | PRIMARY / SECONDARY |
| Attempts | [One application per company](https://elevenlabs.io/startup-grants); [one grant per recipient](https://form.feathery.io/to/N5SXM9) | PRIMARY |
| Decision | Stated: [within one week](https://elevenlabs.io/startup-grants); terms say timing may vary | PRIMARY |
| End state | Drops to the Free plan at 12 months, or earlier when credits run low, unless you choose otherwise. The FAQ says [at 10,000 credits left](https://elevenlabs.io/startup-grants); the terms say [once all 33M are used](https://form.feathery.io/to/N5SXM9) | PRIMARY |
| Permanence | Terms say applications stay open [six months, extendable or terminable at ElevenLabs' discretion](https://form.feathery.io/to/N5SXM9); no start date given. The programme and its terms can change "with or without notice" | PRIMARY |
| Publicity | ElevenLabs gets a [revocable licence to use your name and logo](https://form.feathery.io/to/N5SXM9) | PRIMARY |

**Logo dispute.** One tracker says recipients [must display a Grants logo for 12 months](https://lomtu.com/credits/elevenlabs-startup-grants). The terms copy I opened contains no such duty, and another tracker calls it [an older rule](https://picklime.com/guides/elevenlabs-startup-grants). Read the live terms before accepting.

**What applicants report** (SECONDARY, self-selected, so no acceptance rate can be inferred):

- Accepted: a [solo founder with the voice product still in development](https://www.dzbotics.com/blogs/elevenlabs-startup-grant-xaler); a [paying customer with voice already live, after three weeks](https://www.takgio.com/news/elevenlabs-grant); the unfunded company above, after about five weeks.
- Rejected: [one small software company after about four weeks](https://lomtu.com/credits/elevenlabs-startup-grants), no reason recorded.
- A rejected applicant relays that ElevenLabs looks for [a working website, domain-matched email, the startup on your LinkedIn, and a clear monetisable use case; referral codes are considered; reapplying is possible](https://x.com/SKatalystAI/status/2118714247941132672).

Plan for **three to five weeks**, not one.

## 2. Pricing, and what the grant buys

| Product | List price | Grade |
|---|---|---|
| ElevenAgents (full voice agent) | [$0.08/min, plus LLM, plus $0.010 per text message; $0.16/min burst](https://elevenlabs.io/pricing/agents) | PRIMARY |
| Silence in agent calls | [95% discount on silences longer than 10 seconds](https://help.elevenlabs.io/hc/en-us/articles/29298065878929-How-much-does-ElevenAgents-cost) | PRIMARY |
| LLM in agent calls | [Passed through with no markup](https://elevenlabs.io/docs/eleven-agents/customization/llm); [deducted from your credits](https://elevenlabs.io/pricing/agents); [own model server allowed](https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm) | PRIMARY |
| Text to speech, v4 / v3 | [$0.08 per 1K characters](https://elevenlabs.io/pricing/api) | PRIMARY |
| Text to speech, v4 Turbo / Flash / v3 Conversational | [$0.04 per 1K characters](https://elevenlabs.io/pricing/api) | PRIMARY |
| Realtime speech recognition, Scribe v3 Live | [$0.22 per hour](https://elevenlabs.io/pricing/api) | PRIMARY |
| Credit cost of API speech | [1 credit per character on v4 / v3; 0.5 on Turbo, Flash and v3 Conversational](https://elevenlabs.io/pricing) | PRIMARY |
| Plans | [Free $0 (15 agent min), Starter $6 (75), Creator $22 (275), Pro $99 (1,238), Scale $299 (3,738)](https://elevenlabs.io/pricing/agents) | PRIMARY |

**Grant runway (DERIVED).** Corpus assumption: 5-minute sessions, 4 per user per month, so 20 min/user/month.

ElevenLabs does not say how many credits a grant minute costs, and its published numbers imply two answers.

| Basis | Agent minutes over 12 months | Monthly users at 20 min | At 8 min (2-minute sessions) |
|---|---|---|---|
| Stated "over 680 hours" | 680 × 60 = 40,800 | 40,800 ÷ 12 ÷ 20 = **170** | 425 |
| Today's Scale rate: [1.8M credits](https://elevenlabs.io/pricing) = [3,738 min](https://elevenlabs.io/pricing/agents), so 481.5 credits/min | 33M ÷ 481.5 = 68,530 (1,142 h) | 68,530 ÷ 12 ÷ 20 = **about 285** | about 714 |

- The two advertised numbers do not match each other: 40,800 min × $0.08 = **$3,264**, but 33M ÷ 1.8M × $299 = **$5,482**, which fits "$5,500+" and the second row.
- The 680-hour line probably predates the [May 2026 cut from $0.10 to $0.08](https://elevenlabs.io/blog/weve-lowered-api-agents-pricing-and-introduced-pay-as-you-go). That is inference. **Plan on 170** and ask ElevenLabs which rate the grant plan uses.
- LLM fees reduce both rows. Long silences (95% off after 10 seconds) stretch them slightly.

**After the grant (DERIVED).**

| Users | ElevenAgents, before LLM | ElevenLabs Turbo speech only | Corpus figure for `gpt-realtime-2.1-mini` |
|---|---|---|---|
| 100 | 2,000 min × $0.08 = **$160/mo** | 400 sessions × 1,125 chars × $0.04/1K = **$18/mo** | ~$18/mo (unverified) |
| 10,000 | 200,000 min × $0.08 = **$16,000/mo** | **$1,800/mo** | ~$1,840/mo (unverified) |

The middle column uses the corpus's 90 seconds of agent speech per session at 12.5 characters/second. It excludes speech recognition, LLM and hosting, so it is not like for like: the agent price includes listening. Adding ElevenLabs' own Scribe v3 Live at 10,000 users would cost 200,000 min ÷ 60 × $0.22 = $733, or about $2,533/month in total.

The $16,000 assumes 5-minute sessions. Stream 24 uses 2-minute sessions and gets 80,000 min × $0.08 = $6,400. Calls above the plan's concurrency limit cost double.

**So if ElevenLabs is adopted, buy only the voice, not the agent platform.** Open models would listen and think; ElevenLabs would speak. The grant then stretches further (DERIVED, 1,125 characters × 4 sessions × 12 months = 54,000 characters per user per year):

- v4 or v3 at 1 credit per character: 33M ÷ 54,000 = **about 611 monthly users**.
- v4 Turbo or Flash at the published 0.5 credit: 66M ÷ 54,000 = **about 1,222**. This is the model Rally would use for live speech.
- If the grant follows the Scale plan's included amounts (7,475,000 Turbo characters per 1.8M credits), about 2,500. Unconfirmed; do not plan on it.

## 3. Terms that matter to Rally

| Topic | What the terms say | Action |
|---|---|---|
| Ownership | [You retain rights in Output](https://elevenlabs.io/terms-of-use) (updated 2026-10-09) | None |
| Licence you grant | [Perpetual, irrevocable, sub-licensable; covers any voice in your content, for improving and developing services](https://elevenlabs.io/terms-of-use) | See next row |
| Training | [Opt-out in the "Data use" menu; not retroactive](https://elevenlabs.io/terms-of-use) | **Opt out, and wait until it is processed, before any player audio is sent.** The terms say it takes effect "once the request has been processed by our team" |
| Agent recordings | [Kept with no time limit by default (`retention_days` = -1)](https://elevenlabs.io/docs/eleven-agents/customization/privacy/retention); audio and transcripts set separately. [Audio saving is on by default and can be switched off](https://elevenlabs.io/docs/eleven-agents/customization/privacy/audio-saving) | Turn audio saving off (`record_voice` false), and set transcripts to a short period. A retention of 0 means scheduled deletion, not zero storage |
| Zero retention | **Enterprise only, on the evidence.** Main page: ["Enterprise customers can use Zero Retention Mode"](https://elevenlabs.io/docs/developers/resources/zero-retention-mode). ElevenLabs' agent post: ["available to enterprise clients. Contact sales"](https://elevenlabs.io/blog/guardrails). The [per-agent page](https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm) shows the toggle without naming a plan | Assume the grant does not include it. Do not promise it to players |
| Commercial use | ["Free User" means anyone using it "free of charge", non-commercial only; commercial rights attach to a "paid subscription plan"](https://elevenlabs.io/terms-of-use). Read literally, a free grant is not a paid plan, though the programme requires a monetised product | Use at least Starter ($6) once players hear it. Get grant-plan commercial use confirmed in writing |
| Age | [Apps directed at under-18s prohibited without written approval](https://elevenlabs.io/use-policy) | Existing 18+ gate satisfies this |
| Disclosure | [Must disclose AI where law requires it or silence would materially mislead](https://elevenlabs.io/use-policy) | Say so in onboarding |
| Cloning | [Explicit informed consent required](https://elevenlabs.io/use-policy) | Use a stock voice; never clone a player or a pro |
| Reusing output | [No developing, training, fine-tuning or improving any AI model or service with Output, unless expressly permitted; no using Output to research or develop competing products](https://elevenlabs.io/use-policy) | **Never tune an open voice model on ElevenLabs audio** |
| Liability | [Capped at the greater of $100 or 12 months' fees](https://elevenlabs.io/terms-of-use) | On a free grant, assume $100 |

## 4. Other programmes

| Programme | Open to an unfunded solo founder? | Amount and clock | Catch |
|---|---|---|---|
| [LiveKit](https://livekit.com/startups) | **Yes** (under $5M raised, under 50 staff) | $23K: $6K Scale plan (fee waived), $10K cloud, $7K inference split as $1K for each of seven partners, so only **$1K** is for hosted open-weight Gemma; 12 months from issue | Voice, video or physical AI must be core; incorporated or incorporating; live site naming the founders; in production or launching within 6 months; card on file; [favours net-new projects](http://livekit.com/legal/startup-terms-of-service) |
| [Cartesia](https://cartesia.ai/startups) | **Yes**, any stage | 8M credits plus $299 agent credit per month, 12 months | Moves to $299/month afterwards unless cancelled or downgraded; logo use, and a social post if asked |
| [Deepgram](https://deepgram.com/startup-program) | **Yes** | Direct applicants start at $1,000; up to $100K; 12 months per grant | Launch within 6 months; [perpetual logo licence](https://deepgram.com/startup-program/terms-of-service) |
| [AWS Activate Founders](https://aws.amazon.com/startups/credits) | **Yes** | $1,000 to start, up to $5,000 | $200K tier needs a provider's Org ID; [working website or public profile](https://aws.amazon.com/startups/faq) |
| [Microsoft](https://learn.microsoft.com/en-us/startups/microsoft-for-startups/mfs-faqs) | **Yes**, new Azure customers | $200 for 90 days, then $4,800 for 180 days once the legal entity is verified | Clock is short; [$25K needs 5+ workloads for 60 days](https://learn.microsoft.com/en-us/startups/standard-benefits/unlock-more-benefits) |
| [Google Start tier](https://cloud.google.com/startup/benefits) | **Partly** | Up to $2,000, one year | For startups "planning to seek venture funding soon", under 24 months old |
| [Google Scale tier](https://cloud.google.com/startup/early-stage) | **No**, institutional funding | Up to $200K ($350K for AI) | Bootstrapping does not qualify |
| [NVIDIA Inception](https://www.nvidia.com/en-us/startups/) | **Yes**, any stage | Membership and partner offers; no cash figure published | Must be incorporated, with a clear NVIDIA use case |
| [Together AI](https://www.together.ai/startup-accelerator) | **Yes** (up to $5M raised) | Up to $15K for hosted models | Selection-based |
| [RunPod Starter](https://www.runpod.io/startup-program) | **Yes** (under $1M raised) | $1,000, one year | Useful only for self-hosted GPUs |
| [Modal](https://modal.com/startups) | **No** for the programme | [$30/month free compute](https://modal.com/pricing) for everyone | Programme needs VC money |
| [Groq](https://groq.com/groq-for-startups) | **Closed** | Page now shows the homepage; [formerly $10,000](https://lomtu.com/credits/groq-for-startups) | Older lists still advertise it |
| [Supabase](https://supabase.com/go/aws-activate-offer) | **No** directly | $300, VC-backed only | [Mercury bank customers can get $300](https://mercury.com/perks/supabase) |
| [Vercel](https://vercel.com/startups/credits) | **No** | Up to $30,000 | Needs an approved partner, with proof, and an application within 12 months of the latest round |

**Budget full price for Vercel and Supabase.** Neither has a direct route for a bootstrapped founder.

**Cartesia against ElevenLabs (DERIVED).** Cartesia's page lists [166 h 7 min of agent time for $299](https://cartesia.ai/pricing), $0.03/min before LLM. Over 12 months that is 9,967 × 12 = about 119,600 minutes. Against ElevenLabs' stated 40,800 that is **2.9 times**; against the 68,530 implied by today's Scale rate it is **1.7 times**. Cartesia's allowance arrives monthly, while ElevenLabs gives one 12-month pool. Cartesia also adds 8M speech credits a month (96M a year, 1 credit per character), against 33M in total. After the grant, 200,000 min/month would cost about $6,000 rather than $16,000.

**Stacking.** I found no cross-vendor exclusion in the pages I opened. LiveKit credits [may not be used for benchmarking](http://livekit.com/legal/startup-terms-of-service), so run voice comparisons on free or paid accounts.

## 5. Application checklist

**Before any application**

- [ ] Company formed; same founding date, funding status and team size on every form
- [ ] Email on Rally's own domain, matching the website
- [ ] Live site naming the founder, showing the product, a price, terms and a privacy policy
- [ ] Rally listed on the founder's LinkedIn Experience
- [ ] 60–90 second demo of a real voice booking
- [ ] One paragraph on who pays, how much and when. "Free founding season" alone fails the monetisation test
- [ ] Rally described as a scalable product, not a local league service, because SMBs are excluded
- [ ] Vendor-specific monthly minutes and characters, taken from logs

**On acceptance**

- [ ] Opt out of training and get confirmation; turn audio saving off; set transcript retention; confirm commercial use and the credits-per-minute rate by email
- [ ] Low-balance alert far above 10,000 credits; calendar reminder at month 11
- [ ] Keep the open-model voice working as a fallback

## 6. Evidence to collect in the pilot

The page asks about [the startup, the team and expected growth](https://elevenlabs.io/startup-grants). These measures are my recommendation, not published criteria.

| Evidence | Why it helps |
|---|---|
| Weekly voice users; sessions per user; median session length | Shows voice is core and replaces the 20-minute assumption |
| Requests completed by voice compared with by tapping | Shows voice does a job |
| Match requests filled, and matches actually played, from voice | Ties voice to the outcome Rally sells |
| Turn delay, misheard names and courts, abandoned sessions | Makes a specific quality case |
| Blind preference test: open voice against ElevenLabs | Best answer to "why us?"; also tells us whether to bother |
| Characters and minutes per completed match | Turns the growth plan into a credit request |
| Paid conversions or signed intent to pay | Meets the monetisation requirement |
| Three consented player quotes | Suits vendors that want marketing stories |

## 7. Where this contradicts the corpus

1. **Stream 11 §3:** "streaming vendors bill connection wall-clock", so gating saves nothing. ElevenAgents bills call duration but discounts long silences by 95%. The rule is not universal.
2. **Voice stack report:** ElevenLabs Flash at $0.05 per 1K characters. It is now **$0.04**.
3. **Stream 11 §7** names LiveKit only as an at-scale option. Its startup programme makes it worth pricing for the pilot.
4. **Phase 1 spec:** "no voice surface is reachable by a Player." That conflicts with the founder's new request and with every voice programme's "voice is core" test.

## What this means for Rally

1. **Build open-model first, behind the existing provider-neutral adapter.** The pilot does not need a grant.
2. **Apply to LiveKit first, if the architecture stream selects it,** once the company, site and demo exist and launch is within six months. Do it before becoming a paying customer.
3. **Apply to Cartesia or Deepgram second,** only for a component actually in use.
4. **Apply to ElevenLabs third,** after voice has real use and a price is public. Its clock starts at approval, so an early yes wastes months. The counter-risk is that the programme can close without notice.
5. **Adopt ElevenLabs only if players prefer it in the blind test,** and then for speech only.
6. **Skip Google, Microsoft and NVIDIA for now** unless Rally actually runs workloads there.

## Unknown

- The ElevenLabs form's fields beyond the terms screen; acceptance rate; any scoring rubric.
- Whether ElevenLabs would grant zero retention as an exception; published pages say Enterprise only.
- Exact credits per agent minute on the grant plan: about 800 (stated 680 hours) or about 481 (today's Scale rate).
- Whether grant-plan output is formally "paid" use under the terms.
- LiveKit's per-minute cost after credits: not researched here.
- How long AWS Founders credits last: not found on the pages opened.
- Microsoft's starting credit: the November FAQ says $200, an [October page says $1,000](https://learn.microsoft.com/en-us/startups/build/getting-started/activate) (search excerpt).
- Whether Rally is incorporated: not found in the corpus.

## Verification

Second pass on 2026-12-22, trying to refute each load-bearing claim at the primary page. Copies were dated 2026-11-29 to 2026-12-22. The other programmes in §4 (Deepgram, AWS, Microsoft, Google, NVIDIA, Together, RunPod, Modal, Groq) and the applicant reports in §1 were **not** re-checked.

| Claim | Outcome |
|---|---|
| C1 grant size | Confirmed. The 680 hours and the $5,500 do not agree with each other |
| C2 eligibility | Confirmed. Previous grant recipients and sanctioned countries are also excluded |
| C3 clock and end state | Confirmed. FAQ and terms differ on when an early drop to Free happens |
| C5 $0.08/min, silence discount | Confirmed |
| C6 speech prices | Confirmed. $0.05 was [ElevenLabs' own May 2026 Flash price](https://elevenlabs.io/blog/weve-lowered-api-agents-pricing-and-introduced-pay-as-you-go) |
| C7 170 / 611 users | **Corrected.** 170 is the low end of 170–285. 611 used the v4 rate; Turbo gives about 1,222 |
| C8 $16,000 against $1,800 | Arithmetic confirmed; not like for like. About $2,533 once ElevenLabs listening is added |
| C9 retention and licence | Confirmed. Added the audio-saving switch and the opt-out processing delay |
| C10 zero retention "unresolved" | **Corrected.** ElevenLabs' own pages say Enterprise only |
| C11 reuse of output; free plan | Confirmed. The ban also covers "develop" and "improve" |
| C12 LiveKit | Confirmed on totals. **Corrected:** Gemma is $1K of the $7K |
| C13 Cartesia grant | Confirmed |
| C14 2.9 times | **Corrected** to 1.7–2.9 times |
| C15 Vercel and Supabase | Confirmed. Supabase's startup page lists no credits; Mercury's $300 is an indirect route for new customers |
