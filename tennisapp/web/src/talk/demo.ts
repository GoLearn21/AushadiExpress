/**
 * A pretend neighbourhood, so the screen can be tried before there are players. Everyone in it is
 * fictional. The real app gets `Facts` from the API and sends each `Effect` back to it.
 */
import { slotOf, union, window as open, type Mask } from "@rally/domain/availability";
import { assess, type CommitmentEvent } from "@rally/domain/commitment";
import type { Player } from "@rally/domain/match";
import type { Effect, Facts, Match } from "@rally/domain/voice/brain";

const DAY = 86_400_000;
const days = Array.from({ length: 14 }, (_, d) => d);

export type Draft = Extract<Effect, { do: "save_for_later" }>;
export type World = { facts(): Facts; apply(e: Effect): void; drafts: Draft[] };

export function demoWorld(now = new Date()): World {
  const t = now.getTime();
  const weekday = now.getDay();
  const on = (wanted: number[], from: number, to: number): Mask =>
    union(days.filter((d) => wanted.includes((weekday + d) % 7)).map((d) => open(d, from, to)));
  const kept = (n: number, partners = 6): CommitmentEvent[] =>
    Array.from({ length: n }, (_, i) => ({ atMs: t - (i * 8 + 3) * DAY, opponentId: `x${i % partners}`, outcome: "played" }));
  const player = (id: string, mu: number, results: number, matches: number, free: Mask, travelMinutes: number, courtId: string): Player => ({
    id, firstName: id[0]!.toUpperCase() + id.slice(1), rating: { mu, phi: 0.2, matchesCounted: results },
    free, preferred: free, commitment: assess(kept(matches), t), travelMinutes, courtId, matchesTogetherLast90Days: 0,
  });

  const evenings = on([1, 2, 3, 4], 1080, 1320), mornings = on([0, 6], 420, 720), weekend = on([0, 6], 480, 1140);
  const players = [
    player("maya", 3.6, 12, 14, evenings | mornings, 10, "riverside"),
    player("jordan", 3.4, 7, 9, evenings | weekend, 15, "oakhill"),
    player("priya", 3.8, 9, 11, mornings | on([5], 1080, 1320), 20, "riverside"),
    player("sam", 3.3, 4, 3, evenings | weekend, 10, "oakhill"),
    player("lee", 3.5, 0, 0, weekend, 25, "northside"),
  ];
  const mine: CommitmentEvent[] = [...kept(8), { atMs: t - 100 * DAY, opponentId: "x1", outcome: "cancelled", noticeHours: 5 }];
  let me = { rating: { mu: 3.5, phi: 0.2, matchesCounted: 8 }, free: evenings | weekend, preferred: evenings | weekend, commitment: assess(mine, t) };
  let matches: Match[] = [
    { id: "ask-sam", opponentId: "sam", slot: slotOf(2, 1080), courtId: "oakhill", state: "incoming" },
    { id: "last-week", opponentId: "jordan", slot: 0, courtId: "oakhill", state: "awaiting_score" },
  ];
  let driving = false;
  const drafts: Draft[] = [];

  const setState = (id: string, state: Match["state"]) => { matches = matches.map((m) => (m.id === id ? { ...m, state } : m)); };
  const drop = (id: string) => { matches = matches.filter((m) => m.id !== id); };

  return {
    drafts,
    facts: () => ({
      todayWeekday: weekday, nowMinute: now.getHours() * 60 + now.getMinutes(), darkAtMinute: 1050,
      maxTravelMinutes: 30, slotsNeeded: 3, me, driving, savedCount: drafts.length, players, matches,
      courts: [
        { id: "riverside", name: "Riverside Courts", hasLights: true },
        { id: "oakhill", name: "Oak Hill Park", hasLights: true },
        { id: "northside", name: "Northside Park", hasLights: false },
      ],
    }),
    apply(e) {
      switch (e.do) {
        case "ask_player": matches = [...matches, { id: `ask-${e.playerId}-${e.slot}`, opponentId: e.playerId, slot: e.slot, courtId: e.courtId, state: "asked" }]; break;
        case "accept_ask": setState(e.matchId, "scheduled"); break;
        case "decline_ask": case "cancel_match": case "submit_score": drop(e.matchId); break;
        case "save_availability": me = { ...me, free: me.free | e.mask, preferred: me.preferred | e.mask }; break;
        case "save_for_later": drafts.push(e); break;
        case "driving": driving = e.on; break;
        case "tell_running_late": case "keep_looking": case "open_invite": case "end": break;
      }
    },
  };
}
