/**
 * Who is on the other end of the conversation. The screen only ever gets a `Turn`: words, one card,
 * and buttons. The demo makes them here from made-up people; the real one asks the server.
 */
import { greet, respond } from "@rally/domain/voice/brain";
import { viewTurn, type Turn } from "@rally/domain/voice/view";
import type { World } from "./demo.js";

export type Talk = {
  /** Picks up where they left off, or starts with whoever is waiting. */
  open(): Promise<Turn>;
  /** Rejects only if nothing was done. */
  say(words: string, how: { typed: boolean }): Promise<Turn>;
};

export function demoTalk(world: World, first: boolean): Talk {
  let turn = 0, state = greet(world.facts(), [], first);
  return {
    async open() {
      if (turn > 0 && state.memory.pending === null) state = greet(world.facts(), state.memory.handled);
      return viewTurn(++turn, null, state, world.facts());
    },
    async say(words) {
      const r = respond(state.memory, words, world.facts());
      state = r;
      r.effects.forEach(world.apply);
      return viewTurn(++turn, words, r, world.facts());
    },
  };
}
