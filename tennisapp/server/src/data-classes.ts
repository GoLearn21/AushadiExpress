/**
 * Everything we hold about a person, column by column, and what happens to it when they leave. A
 * test reads the real schema and fails if a column is missing here. Leaving reads this list too: a
 * table of `gone` rows is emptied because it is listed, not because someone remembered it.
 *
 * What is kept is facts about matches, tied to "Former player", so the other person's record stays true.
 */
export type DataClass = "identity" | "contact" | "schedule" | "place" | "level" | "matches" | "conduct" | "words" | "safety" | "device";
export type OnDelete = "erase" | "keep";

type Columns = Partial<Record<DataClass, string>>;
type Table = {
  /** The column that says whose row it is. */
  whose?: string;
  /** The whole row goes when they leave. */
  gone?: true;
  erase?: Columns;
  keep?: Columns;
  /** Not about a person. */
  plain?: string;
};

export const TABLES: Record<string, Table> = {
  player: { whose: "id",
    erase: {
      identity: "auth_provider auth_subject first_name", contact: "email phone phone_verified_at sms_ok", place: "max_travel_minutes",
      level: "declared_level years_away", schedule: "availability_confirmed_at", matches: "invited_by",
    },
    // A home court is one of a handful of public ones, and the proof they were an adult is not theirs alone.
    keep: { identity: "id adult_at created_at deleted_at", place: "market_id home_facility_id", level: "band mu phi sigma seed_mu matches_counted", conduct: "mark_held mark_policy_version paused_at" },
    plain: "synthetic" },
  player_photo: { whose: "player_id", gone: true, erase: { identity: "player_id bytes created_at" } },
  consent: { whose: "player_id", gone: true, erase: { conduct: "id player_id kind version agreed at" } },
  availability: { whose: "player_id", gone: true, erase: { schedule: "id player_id weekday on_date from_minute to_minute strength created_at" } },
  search: { whose: "player_id", gone: true, erase: { schedule: "player_id windows created_at expires_at" } },
  hold: { whose: "player_id", gone: true, erase: { matches: "player_id pass_id pool near_fits at" } },
  conversation: { whose: "player_id", gone: true, erase: { words: "player_id turn memory driving at" } },
  saved_item: { whose: "player_id", gone: true, erase: { words: "id player_id item at" } },
  notification_delivery: { whose: "player_id", gone: true,
    erase: { words: "id market_id player_id channel template params link urgent state attempts next_try_at sent_at provider_id error dedupe_key origin_req_id created_at" } },
  push_subscription: { whose: "player_id", gone: true, erase: { contact: "endpoint player_id keys created_at gone_at" } },
  feedback: { whose: "player_id", gone: true, erase: { words: "id market_id player_id category screen about_req_id state created_at" } },
  court_correction: { whose: "player_id", gone: true, erase: { words: "id facility_id player_id field value state created_at" } },
  invite: { whose: "player_id", gone: true, erase: { identity: "code player_id created_at" } },
  // Blocks protect two people from meeting. Once one has gone there is nobody left to meet.
  block: { erase: { safety: "blocker_id blocked_id at" } },
  client_error: { erase: { device: "player_h message build screen about_req_id at id" } },
  idempotency: { erase: { device: "actor body key capability request_hash at" } },
  rate_bucket: { erase: { device: "owner bucket tokens at" } },
  // Held only until the sign-in provider has deleted the sign-in too, then a week as a mark that can't be turned back.
  auth_removal: { erase: { identity: "subject at" }, plain: "market_id" },

  offer: {
    erase: { schedule: "reasons" },
    keep: { matches: "seeker_id candidate_id facility_id starts_at state decline_reason decided_at score" },
    plain: "id pass_id market_id minutes policy_version arm sampled answer_by created_at" },
  match: {
    keep: { matches: "a_id b_id facility_id starts_at minutes kind source state a_confirmed_at b_confirmed_at a_here_at b_here_at closed_at result resolution", conduct: "cancelled_by cancel_reason" },
    plain: "id market_id offer_id answer_by sampled rating_weight rated_period origin_req_id created_at" },
  reschedule: { whose: "by_id", keep: { matches: "by_id starts_at state" }, plain: "id match_id answer_by created_at" },
  attestation: { whose: "player_id", keep: { matches: "player_id side report feel received_at" }, plain: "id match_id canon digest" },
  no_show: { whose: "accused_id", keep: { conduct: "accused_id reporter_id reported_at counts_at state" }, plain: "match_id" },
  commitment_event: { whose: "player_id", keep: { conduct: "player_id opponent_id outcome notice_hours said_by at superseded_at" }, plain: "id match_id" },
  rating_snapshot: { whose: "player_id", keep: { level: "player_id period mu phi sigma matches_counted at" }, plain: "id market_id policy_version supersedes" },
  // What was reported stays readable by the people who run Rally, whoever leaves.
  report: { keep: { safety: "reporter_id accused_id match_id category severity state outcome created_at closed_at" }, plain: "id market_id due_at" },
  support_minutes: { whose: "player_id", keep: { conduct: "player_id cause capability seconds at" }, plain: "id market_id operator_subject" },
  domain_event: { whose: "player_id", erase: { device: "props" }, keep: { matches: "player_id type at match_id offer_id" }, plain: "id market_id req_id policy_version" },
  audit_event: { erase: { device: "props" }, keep: { conduct: "actor capability subject at" }, plain: "id source market_id req_id" },

  market: { plain: "id name timezone auto_offers review_one_in synthetic created_at" },
  facility: { plain: "id market_id name meet_at has_lights surface limit_minutes lat lon active" },
  operator: { plain: "auth_subject market_id" },
  matcher_pass: { plain: "id market_id as_of cause phase players pairs offers ms policy_version error" },
  ruling: { plain: "id match_id by_operator report resolution at" },
  policy: { plain: "version effective_from doc published_by created_at" },
  experiment: { plain: "key arms starts_at ends_at" },
  learning: { plain: "id question policy_before policy_after n effect decision saved_query at" },
  job_run: { plain: "id job market_id as_of started_at finished_at changed error" },
};

const words = (s = "") => s.split(" ").filter(Boolean);
const personal = Object.entries(TABLES).flatMap(([table, t]) => (["erase", "keep"] as const).flatMap((onDelete) =>
  Object.entries(t[onDelete] ?? {}).flatMap(([cls, cols]) => words(cols).map((c) => [`${table}.${c}`, { class: cls as DataClass, onDelete }] as const))));
/** "player.email" → what it is and what leaving does to it. */
export const DATA_CLASSES: ReadonlyMap<string, { class: DataClass; onDelete: OnDelete }> = new Map(personal);
export const NOT_PERSONAL: ReadonlySet<string> = new Set(Object.entries(TABLES).flatMap(([table, t]) => words(t.plain).map((c) => `${table}.${c}`)));
/** Tables whose rows go when the person does, and the column that says whose they are. */
export const ROWS_GONE = Object.entries(TABLES).flatMap(([table, t]) => (t.gone && t.whose ? [{ table, whose: t.whose }] : []));
