/**
 * Everything worth remembering, as a closed set. Anything counted is recorded here, on the server.
 * The field names are a contract: fixtures/events.json fails the build if one changes (Seam 2).
 */
import { ulid } from "ulid";
import type { Ctx } from "./capability.js";

/** Field names per event. Ids of the Player, Match and Offer are columns, not props. */
export const EVENTS = {
  joined: ["band", "years_away", "declared_level", "invited"],
  availability_saved: ["source", "windows"],
  availability_confirmed: [],
  availability_went_stale: [],
  search_started: ["windows"],
  pass_finished: ["pass_id", "players", "pairs", "offers", "ms"],
  offer_made: ["pass_id", "score", "fit", "arm", "sampled", "state"],
  offer_released: ["by"],
  offer_accepted: ["score", "arm"],
  offer_declined: ["reason", "score", "arm"],
  offer_lapsed: ["arm"],
  offer_lost_race: ["arm"],
  first_offer_overdue: ["hours"],
  hold_seen: ["pool"],
  reveal_reached: [],
  asked: ["source", "level_gap", "travel_minutes", "sampled"],
  ask_accepted: ["hours_waited"],
  ask_declined: [],
  ask_expired: [],
  match_confirmed_by_player: ["both"],
  match_released: ["silent_sides"],
  match_cancelled: ["reason", "notice_hours"],
  running_late: ["minutes"],
  arrived: [],
  court_taken: ["court"],
  reschedule_proposed: ["hours_moved"],
  reschedule_answered: ["answer"],
  score_reported: ["outcome", "canon"],
  score_countersigned: ["outcome"],
  score_disputed: [],
  score_auto_confirmed: ["outcome"],
  dispute_ruled: ["resolution"],
  no_show_reported: [],
  no_show_contested: [],
  no_show_counted: [],
  rematch_intent: [],
  commitment_changed: ["from", "to", "policy_version"],
  rating_moved: ["mu_from", "mu_to", "phi_to", "matches_counted"],
  turn_taken: ["heard_as", "misses", "driving", "typed", "effects"],
  listened: ["ms", "audio_ms", "empty", "host"],
  consent_given: ["kind", "version", "agreed"],
  push_enabled: [],
  message_sent: ["channel", "template", "lag_ms"],
  message_failed: ["channel", "template", "attempts"],
  invite_made: [],
  blocked: [],
  reported: ["category", "severity"],
  starved_by_blocks: [],
  account_deleted: [],
  player_removed: [],
  data_exported: [],
  policy_published: ["version", "rollback_of"],
  feedback_given: ["category", "screen"],
} as const satisfies Record<string, readonly string[]>;
export type EventType = keyof typeof EVENTS;
type Props<T extends EventType> = { [K in (typeof EVENTS)[T][number]]: string | number | boolean | null | object };
export type About = { playerId?: string | null; matchId?: string | null; offerId?: string | null; marketId?: string | null };

export async function emit<T extends EventType>(ctx: Ctx, type: T, props: Props<T>, about: About = {}): Promise<void> {
  const row = {
    id: ulid(), at: ctx.now, type,
    market_id: about.marketId ?? ctx.marketId, player_id: about.playerId === undefined ? ctx.playerId : about.playerId,
    match_id: about.matchId ?? null, offer_id: about.offerId ?? null,
    req_id: ctx.reqId, policy_version: ctx.policy.version, props: ctx.sql.json(props as never),
  };
  await ctx.sql`insert into domain_event ${ctx.sql(row)}`;
}
