# 30: The voice: open model, clips first

**What to build:** Rally speaks with Phonon 31M instead of the phone's own voice. Fixed lines are rendered once at build time; sentences with names, times and places are rendered on demand, cached by hash, and kept private. One audio element, unlocked by the opening tap, plays them all.

**Blocked by:** 28

**Status:** ready-for-agent

- [ ] A blind listening test with 10 players across 4 open voices chooses the voice; results recorded
- [ ] Pronunciation is checked for the pilot's court names and the most common player names, with a fix list
- [ ] First sound within 1.5 s at the median on a mid-range Android phone
- [ ] Only server-built sentences can be rendered; arbitrary text is refused
- [ ] The page says the voice is synthetic
- [ ] Swapping in another voice provider is one file and a re-render
