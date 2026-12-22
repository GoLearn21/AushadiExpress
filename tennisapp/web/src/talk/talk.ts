/**
 * Who is on the other end of the conversation. The screen only ever gets a `Turn`: words, one card,
 * and buttons. The demo makes them here from made-up people; the real one asks the server.
 */
import { greet, respond } from "@rally/domain/voice/brain";
import { viewTurn, type Turn } from "@rally/domain/voice/view";
import { Refused, type Api } from "../api.js";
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

/** The real one. What was said, what is waiting and who is nearby all live on the server. */
export function serverTalk(api: Api): Talk {
  let turn = 0;
  const got = (t: Turn) => { turn = t.turn; return t; };
  return {
    open: async () => got(await api.post<Turn>("/v1/talk/open")),
    async say(words, { typed }) {
      try { return got(await api.post<Turn>("/v1/talk/turn", { turn, heard: words.slice(0, 300), typed })); }
      catch (e) {
        // Another tab, or an answer that arrived late: show what is really being asked, and do nothing.
        if (e instanceof Refused && e.code === "stale_turn" && e.detail) return got(e.detail as Turn);
        throw e;
      }
    },
  };
}
