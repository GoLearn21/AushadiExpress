# 27: The Talk screen on real data

**What to build:** The Talk screen in `web/src/talk` stops using its made-up neighbourhood. The API returns the `Facts` the conversation needs and accepts each `Effect`, so asking, answering, saving free time, cancelling and scoring all happen for real. The conversation engine in `domain/src/voice` is unchanged; the server re-checks every effect against current state before it happens.

**Blocked by:** 07, 08, 11, 12, 13

**Status:** ready-for-agent

- [ ] `GET /v1/talk/facts` returns only fields the player may see: no other player's misses, rates, address or phone number (asserted at Seam 1)
- [ ] The server ranks and returns one Offer at a time, never the list of players or their schedules (the demo holds a made-up list in the browser; real data must not)
- [ ] Listening uses hosted Whisper through `Ears`: the key stays on the server, audio is capped at 15 seconds and not stored, a second host is a setting
- [ ] Asks that meet rules agreed in advance go out automatically; a sample is reviewed
- [ ] Each effect is a command with an idempotency key; repeating it does nothing new
- [ ] An offer that has gone stale is refused by the server and the screen says so and offers the next one
- [ ] Rally says it is done only after the server confirms; on failure it says it did not go through
- [ ] Waiting asks are read first; answering one leads to the next
- [ ] The demo neighbourhood remains only behind a demo address, still labelled
