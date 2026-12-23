# 29: The commitment grade, end to end

**What to build:** Every accepted match ends in one recorded outcome, and `domain/src/commitment.ts` turns those into the standing the matcher, the card and the voice all read. A no-show counts only after the accused player has been told and has had 72 hours.

**Blocked by:** 12, 13, 16

**Status:** ready-for-agent

- [ ] Outcomes come from events, never opinions, and each is traceable to who said what and when
- [ ] A no-show report notifies the other player; silence for 72 hours or an upheld dispute counts it, a contest without clear evidence does not
- [ ] The mark is easier to keep than to earn: the held state is stored, and the policy version is stored with it
- [ ] Two no-shows in twelve months pause matching and open an Operator task; the player is told why and how to contest it
- [ ] Only the player can see their own misses; a Seam 1 test asks for someone else's and gets nothing
- [ ] A golden fixture at Seam 2 carries the worked table from `research/26`
