/**
 * What the web app receives about matches. Shared as types so the two cannot drift. Everything here is
 * safe to show: no misses, rates, exact levels, schedules, coordinates or email, and no reason someone said no.
 */

/** An instant, and the words for it in the Market's own time. The phone does no date arithmetic. */
export type When = { startsAt: string; words: string };

export type MatchStatus =
  | "waiting_on_me" | "waiting_on_them"
  /** Agreed; then confirmed by both, which is when phone numbers are exchanged. */
  | "on" | "confirmed"
  /** Played, as far as we know. */
  | "awaiting_score" | "awaiting_agreement" | "score_disputed" | "settled"
  /** Someone says I wasn't there; or a no-show is being looked at. */
  | "did_you_miss_it" | "under_review"
  /** Never happened. */
  | "declined" | "no_answer" | "withdrawn" | "cancelled" | "released" | "not_played";

/** What this Player may do right now. The server decides; the screen draws a button for each. */
export type MatchAction =
  | "accept" | "decline" | "confirm" | "add_photo" | "cancel" | "late" | "here" | "move_court"
  | "propose_time" | "accept_time" | "decline_time" | "report_score" | "no_show" | "contest" | "play_again" | "find_another" | "report_player";

export type Opponent = {
  firstName: string;
  /** "Reliable", "4 matches on Rally" or "New to Rally". */
  standing: string; reliable: boolean;
  /** Compared with me, in words. Never a number. */
  level: string;
  photo: string | null;
};

/** One Match, from my side of it. */
export type Ticket = {
  id: string; status: MatchStatus; kind: "match" | "hit";
  headline: string; note: string | null;
  opponent: Opponent;
  when: When; minutes: number;
  /** The same moment in pieces, for the ticket's stub: "Sat", "26", "Dec", "10 am". */
  date: { weekday: string; day: string; month: string; clock: string };
  court: { id: string; name: string; meetAt: string };
  /** Who brings the balls, and one line of etiquette. */
  balls: string; etiquette: string;
  answerBy: When | null;
  confirm: { opens: When; by: When; mine: boolean; theirs: boolean } | null;
  here: { mine: boolean; theirs: boolean };
  /** Only once both have confirmed, and only while the match is on. */
  phone: string | null;
  /** What calling it off costs, shown before anyone commits. */
  cancelling: { ladder: Array<{ notice: string; counts: string; now: boolean }>; now: string; alwaysFree: string } | null;
  /** A new time one of us has asked for. The match stays as it is until the other agrees. */
  newTime: (When & { mine: boolean; answerBy: When }) | null;
  actions: MatchAction[];
};

export type MatchList = {
  waitingOnMe: Ticket[]; waitingOnThem: Ticket[]; upcoming: Ticket[]; awaitingScore: Ticket[]; recent: Ticket[];
};
export type TimesThatWork = {
  times: When[];
  /** The one to ask for in one tap, the same time next week if both can, and the question to ask it with. */
  again: (When & { say: string }) | null;
};
