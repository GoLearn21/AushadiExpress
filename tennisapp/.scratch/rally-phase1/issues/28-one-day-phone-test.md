# 28: One day with real phones

**What to build:** A test page and a written result that decide where listening happens. Run Moonshine Tiny (in the app now) and Moonshine Small (`@moonshine-ai/moonshine-wasm`) against hosted Whisper turbo on real devices, with real people, including non-native speakers. This is a kill test: the pilot listens on a server unless on-phone listening passes; it does not get argued with.

**Blocked by:** None - can start immediately

**Status:** ready-for-human

- [ ] Two iPhones (iOS 26 and the current iOS 27), one Pixel, one Galaxy; speaker, earbuds, car Bluetooth while parked
- [ ] Ten turns in a row, lock and return, an incoming call mid-turn, first-load time on mobile data
- [ ] 20 scripted phrases per person from at least 6 people; word errors, wrong-day rate, and nearby player and court names
- [ ] Pass: final words within 1 s of finishing, no crash, right name in the top two 9 times in 10
- [ ] The turn-taking bugs listed in `research/28` are each checked and marked fixed or present
- [ ] Safari memory over ten turns (WebKit reports of 5.6 GB or more with this engine), and whether the model survives seven idle days
- [ ] Finishing pauses of 900, 1,300 and 1,600 ms: how often each cuts someone off
- [ ] The microphone: how often each phone asks again
- [ ] Screen reader, large text and landscape on one iPhone and one Android phone
- [ ] Result written to the learnings ledger with the decision it caused
