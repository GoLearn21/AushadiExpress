/**
 * Every "no" the system gives, named, so a Player can be told which one it was (story 87).
 * `say` is written for a person and is safe to show or speak: it never explains a block.
 */
export const REFUSALS = {
  signed_out: [401, "Please sign in again."],
  not_joined: [403, "Finish setting up first."],
  not_operator: [403, "That's for the person who runs this area."],
  not_found: [404, "I can't find that."],
  bad_input: [400, "Something in that didn't make sense."],
  key_missing: [400, "Something went wrong sending that. Try again."],
  key_reused: [422, "Something went wrong sending that. Try again."],
  too_often: [429, "That's a lot at once. Try again a bit later."],
  unavailable: [503, "That isn't working right now. Try again in a minute."],
  // Joining
  level_from_matches: [409, "Your matches set your level now."],
  bad_photo: [422, "I can't use that photo. Try another one."],
  adults_only: [403, "Rally is for people 18 and over."],
  already_joined: [409, "You're already set up."],
  // Matches
  time_gone: [409, "That time has just gone."],
  busy_then: [409, "You already play then."],
  paused: [403, "Your matching is paused until we've talked. We'll be in touch."],
  not_your_turn: [409, "That's waiting on the other player."],
  not_yet: [409, "It's too early for that."],
  too_late: [409, "It's too late for that."],
  already_done: [409, "That's already settled."],
  offer_gone: [409, "That one has just gone. Nothing you did. We're finding you another."],
  photo_first: [409, "Add a photo first, so they know who to look for."],
  no_other_court: [409, "No other court nearby works at that time."],
  // Scores
  score_reversed: [409, "You've both said you won with that score. Check whose games are whose."],
  score_changed: [409, "They've just changed the score. Have another look."],
  no_score_needed: [409, "That one was just a hit, so there's no score."],
  impossible_score: [422, "That isn't a finished score. Check each set."],
  // Talking
  stale_turn: [409, "Things moved on. Here's where we are."],
  no_consent: [403, "I need your okay before I listen."],
  too_long: [413, "That was a bit long. Try it in one short sentence."],
  // The Operator
  too_few_markets: [409, "An experiment needs at least eight Markets."],
  experiment_running: [409, "Another experiment is running then. Pick dates that don't overlap it."],
  cant_pair: [409, "Those two can't play then. One of them may be busy, paused or already asked, or the court closed or dark. Try another time, court or person."],
  policy_changed: [409, "Someone published newer settings. Have a look at those first."],
} as const satisfies Record<string, readonly [number, string]>;
export type RefusalCode = keyof typeof REFUSALS;

export class Refusal extends Error {
  readonly status: number;
  readonly say: string;
  constructor(readonly code: RefusalCode, readonly detail?: unknown) {
    super(code);
    [this.status, this.say] = REFUSALS[code];
  }
}
export function refuse(code: RefusalCode, detail?: unknown): never { throw new Refusal(code, detail); }
