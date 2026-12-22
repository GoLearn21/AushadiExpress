# 31: How people really talk

**What to build:** A bank of about 200 real, consented phrases with the right answer for each, and a report that scores the parser on it. Where the parser fails, a small open model may fill in the intent and time, behind an adapter, with a strict schema. It can point only at options the server already offered.

**Blocked by:** 27, 33

**Status:** ready-for-agent

- [ ] Phrases come from real players with consent, with some from cars and courts; names are removed before storage
- [ ] Scored on exact day, time and intent; a wrong day counts double
- [ ] The model is called only when the parser is unsure, has a time limit, and falls back to on-screen choices
- [ ] The model cannot return a person, rating, record or sentence: the schema has no field for one
- [ ] `domain/test/voice/phrases.txt` (373 invented phrases) is the start; real phrases are added to it, never replaced by it
- [ ] Hard gate: in about 200 real requests, no refusal or hesitation is ever taken as a yes
- [ ] Target: 95% of ordinary requests right, and no wrong day acted on
