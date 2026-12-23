-- Rally's whole schema. Tables hold facts; timed changes are made by jobs that take the time as a
-- parameter (server/src/jobs.ts). Every table has row level security on and no policy, so nothing is
-- reachable through Supabase's public data API: only our server, connecting as the owner, sees rows.

-- Place ------------------------------------------------------------------------------------------
create table market (
  id text primary key,
  name text not null,
  timezone text not null,
  -- Offers the Matcher makes go out by themselves; otherwise the Operator approves each one.
  auto_offers boolean not null default false,
  review_one_in int not null default 5 check (review_one_in > 0),
  synthetic boolean not null default false,
  created_at timestamptz not null default now()
);

create table facility (
  id text primary key,
  market_id text not null references market,
  name text not null,
  meet_at text not null default 'the main gate',
  has_lights boolean not null default false,
  surface text not null default 'hard' check (surface in ('hard', 'clay', 'grass', 'carpet')),
  limit_minutes int,
  lat double precision not null,
  lon double precision not null,
  active boolean not null default true
);
create index on facility (market_id);

-- People -----------------------------------------------------------------------------------------
create table player (
  id text primary key,
  auth_provider text not null,
  auth_subject text not null unique,
  market_id text not null references market,
  home_facility_id text not null references facility,
  first_name text not null,
  email text,
  phone text,
  phone_verified_at timestamptz,
  sms_ok boolean not null default false,
  adult_at timestamptz not null,
  band text not null check (band in ('rusty', 'steady', 'solid', 'sharp', 'match_tough')),
  declared_level numeric(3,1),
  years_away text not null default 'none' check (years_away in ('none', 'under_two', 'two_to_five', 'over_five')),
  mu double precision not null,
  phi double precision not null,
  sigma double precision not null,
  -- The level they said they were. Placement never shows a player moving below where they started.
  seed_mu double precision not null,
  matches_counted int not null default 0,
  max_travel_minutes int not null default 30 check (max_travel_minutes between 5 and 120),
  -- Easier to keep than to earn, so whether it is held is remembered (ADR-038).
  mark_held boolean not null default false,
  mark_policy_version int,
  paused_at timestamptz,
  availability_confirmed_at timestamptz,
  invited_by text references player,
  synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on player (market_id) where deleted_at is null;

create table player_photo (
  player_id text primary key references player on delete cascade,
  bytes bytea not null check (octet_length(bytes) <= 60000),
  created_at timestamptz not null default now()
);

create table consent (
  id text primary key,
  player_id text not null references player on delete cascade,
  kind text not null check (kind in ('terms', 'hosted_listening', 'phrase_bank', 'sms')),
  version int not null,
  agreed boolean not null,
  at timestamptz not null
);
create index on consent (player_id, kind, at desc);

create table block (
  blocker_id text not null references player on delete cascade,
  blocked_id text not null references player on delete cascade,
  at timestamptz not null,
  primary key (blocker_id, blocked_id)
);
create index on block (blocked_id);

create table operator (
  auth_subject text not null,
  market_id text not null references market,
  primary key (auth_subject, market_id)
);

-- Time -------------------------------------------------------------------------------------------
-- Wall-clock minutes in the Market's timezone. Weekly (weekday set, 0 = Sunday) or one date.
create table availability (
  id text primary key,
  player_id text not null references player on delete cascade,
  weekday smallint check (weekday between 0 and 6),
  on_date date,
  from_minute int not null check (from_minute between 0 and 1410 and from_minute % 30 = 0),
  to_minute int not null check (to_minute between 30 and 1440 and to_minute % 30 = 0),
  strength text not null default 'preferred' check (strength in ('preferred', 'hard', 'soft')),
  created_at timestamptz not null,
  check (from_minute < to_minute),
  check ((weekday is null) <> (on_date is null))
);
create index on availability (player_id);

-- "Keep looking": what someone asked for that nobody fitted yet. Absolute times, so it survives midnight.
create table search (
  player_id text primary key references player on delete cascade,
  -- [{ "date": "2026-12-26", "from": 480, "to": 720 }], or null for "any time I'm free"
  windows jsonb,
  created_at timestamptz not null,
  expires_at timestamptz not null
);

-- Offers and matches -----------------------------------------------------------------------------
create table matcher_pass (
  id text primary key,
  market_id text not null references market,
  as_of timestamptz not null,
  cause text not null check (cause in ('schedule', 'operator')),
  phase text not null default 'running' check (phase in ('running', 'done', 'failed')),
  players int not null default 0,
  pairs int not null default 0,
  offers int not null default 0,
  ms int,
  policy_version int not null,
  error text
);
create index on matcher_pass (market_id, as_of desc);

-- What the Matcher wrote for each Player to read while they wait. Never computed on read.
create table hold (
  player_id text primary key references player on delete cascade,
  pass_id text not null references matcher_pass,
  pool int not null,
  near_fits jsonb not null,
  at timestamptz not null
);

create table offer (
  id text primary key,
  pass_id text references matcher_pass,
  market_id text not null references market,
  seeker_id text not null references player,
  candidate_id text not null references player,
  facility_id text not null references facility,
  starts_at timestamptz not null,
  minutes int not null,
  score int not null,
  reasons jsonb not null default '[]',
  policy_version int not null,
  arm text,
  state text not null check (state in ('queued', 'live', 'accepted', 'declined', 'lapsed', 'superseded', 'rejected')),
  sampled boolean not null default false,
  answer_by timestamptz not null,
  decline_reason text,
  created_at timestamptz not null,
  decided_at timestamptz,
  check (seeker_id <> candidate_id)
);
create index on offer (seeker_id, state);
create index on offer (market_id, state, created_at);
-- One Offer in front of a Player at a time.
create unique index one_live_offer on offer (seeker_id) where state = 'live';

create table match (
  id text primary key,
  market_id text not null references market,
  -- side a asked; side b answered. Match-absolute, never "me" and "them".
  a_id text not null references player,
  b_id text not null references player,
  facility_id text not null references facility,
  starts_at timestamptz not null,
  minutes int not null check (minutes between 30 and 240),
  kind text not null default 'match' check (kind in ('match', 'hit')),
  source text not null check (source in ('talk', 'offer', 'operator', 'rematch')),
  offer_id text references offer,
  state text not null check (state in
    ('asked', 'declined', 'expired', 'scheduled', 'awaiting_countersign', 'disputed', 'confirmed', 'cancelled')),
  answer_by timestamptz not null,
  sampled boolean not null default false,
  a_confirmed_at timestamptz,
  b_confirmed_at timestamptz,
  a_here_at timestamptz,
  b_here_at timestamptz,
  cancelled_by smallint check (cancelled_by in (0, 1)),
  cancel_reason text,
  closed_at timestamptz,
  -- Set when the result is settled. Never edited afterwards: a ruling supersedes it in `ruling`.
  result jsonb,
  resolution text check (resolution in ('mutual', 'auto_confirmed', 'ruled', 'walkover', 'no_show', 'voided')),
  rating_weight double precision,
  rated_period date,
  origin_req_id text not null,
  created_at timestamptz not null,
  check (a_id <> b_id)
);
create index on match (a_id, state, starts_at);
create index on match (b_id, state, starts_at);
create index on match (market_id, state, starts_at);

create table reschedule (
  id text primary key,
  match_id text not null references match,
  by_id text not null references player,
  starts_at timestamptz not null,
  state text not null check (state in ('open', 'accepted', 'countered', 'declined', 'lapsed')),
  answer_by timestamptz not null,
  created_at timestamptz not null
);
create unique index one_open_reschedule on reschedule (match_id) where state = 'open';

-- What each Player said the score was, exactly as canonicalised. Append-only.
create table attestation (
  id text primary key,
  match_id text not null references match,
  player_id text not null references player,
  side smallint not null check (side in (0, 1)),
  canon int not null,
  report jsonb not null,
  digest text not null,
  feel text check (feel in ('tougher', 'same', 'easier')),
  received_at timestamptz not null,
  unique (match_id, side)
);

create table ruling (
  id text primary key,
  match_id text not null references match,
  by_operator text not null,
  report jsonb,
  resolution text not null,
  at timestamptz not null
);

create table no_show (
  match_id text not null references match,
  accused_id text not null references player,
  reporter_id text not null references player,
  reported_at timestamptz not null,
  counts_at timestamptz not null,
  state text not null check (state in ('open', 'contested', 'counted', 'dropped')),
  primary key (match_id, accused_id)
);

-- Whether each Player did what they agreed to, one current row per Player per Match (ADR-038).
create table commitment_event (
  id text primary key,
  player_id text not null references player,
  opponent_id text not null references player,
  match_id text not null references match,
  outcome text not null check (outcome in ('played', 'cancelled', 'went_silent', 'no_show', 'not_their_doing', 'unresolved')),
  notice_hours double precision,
  said_by text not null,
  at timestamptz not null,
  superseded_at timestamptz,
  check (outcome <> 'cancelled' or notice_hours is not null)
);
create unique index one_outcome on commitment_event (match_id, player_id) where superseded_at is null;
create index on commitment_event (player_id) where superseded_at is null;

create table rating_snapshot (
  id text primary key,
  player_id text not null references player,
  market_id text not null references market,
  period date not null,
  mu double precision not null,
  phi double precision not null,
  sigma double precision not null,
  matches_counted int not null,
  policy_version int not null,
  supersedes text references rating_snapshot,
  at timestamptz not null
);
create index on rating_snapshot (player_id, period desc);

-- Talking ----------------------------------------------------------------------------------------
-- The conversation is kept here, not on the phone: it holds facts about other Players.
create table conversation (
  player_id text primary key references player on delete cascade,
  turn int not null,
  memory jsonb not null,
  driving boolean not null default false,
  at timestamptz not null
);

create table saved_item (
  id text primary key,
  player_id text not null references player on delete cascade,
  -- An ask keeps its real start time, never "slot 12 from today".
  item jsonb not null,
  at timestamptz not null
);
create index on saved_item (player_id, at);

-- Messages ---------------------------------------------------------------------------------------
create table notification_delivery (
  id text primary key,
  market_id text not null references market,
  player_id text references player on delete cascade, -- null: the Operator
  channel text not null check (channel in ('sms', 'web_push', 'email', 'fcm', 'apns', 'operator')),
  template text not null,
  params jsonb not null,
  link text not null,
  urgent boolean not null default false,
  state text not null default 'queued' check (state in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0,
  next_try_at timestamptz not null,
  sent_at timestamptz,
  provider_id text,
  error text,
  dedupe_key text unique,
  origin_req_id text not null,
  created_at timestamptz not null
);
create index on notification_delivery (next_try_at) where state in ('queued', 'sending');
create index on notification_delivery (player_id, created_at);

create table push_subscription (
  endpoint text primary key,
  player_id text not null references player on delete cascade,
  keys jsonb not null,
  created_at timestamptz not null,
  gone_at timestamptz
);
create index on push_subscription (player_id) where gone_at is null;

-- Safety, support --------------------------------------------------------------------------------
create table report (
  id text primary key,
  market_id text not null references market,
  reporter_id text not null references player,
  accused_id text not null references player,
  match_id text references match,
  category text not null check (category in ('in_danger', 'threatened', 'harassed', 'unsafe_play', 'not_who_they_said', 'other')),
  severity text not null check (severity in ('page_now', 'same_day', 'normal')),
  state text not null default 'open' check (state in ('open', 'closed')),
  due_at timestamptz not null,
  outcome text,
  created_at timestamptz not null,
  closed_at timestamptz
);
create unique index one_open_report on report (reporter_id, accused_id) where state = 'open';

create table feedback (
  id text primary key,
  market_id text not null references market,
  player_id text not null references player on delete cascade,
  category text not null,
  screen text not null,
  about_req_id text,
  state text not null default 'open' check (state in ('open', 'closed')),
  created_at timestamptz not null
);

create table client_error (
  id text primary key,
  player_h text,
  message text not null,
  build text not null,
  screen text not null,
  about_req_id text,
  at timestamptz not null
);

create table court_correction (
  id text primary key,
  facility_id text not null references facility,
  player_id text not null references player on delete cascade,
  field text not null check (field in ('has_lights', 'surface', 'limit_minutes', 'closed')),
  value text not null,
  state text not null default 'open' check (state in ('open', 'accepted', 'rejected')),
  created_at timestamptz not null
);

create table invite (
  code text primary key,
  player_id text not null references player on delete cascade,
  created_at timestamptz not null
);

-- Sign-ins of people who left, waiting to be deleted at the sign-in provider. Drained by a job.
create table auth_removal (
  subject text primary key,
  market_id text not null references market,
  at timestamptz not null
);

create table support_minutes (
  id text primary key,
  market_id text not null references market,
  operator_subject text not null,
  player_id text references player,
  cause text not null,
  capability text not null,
  seconds int not null,
  at timestamptz not null
);

-- Machinery --------------------------------------------------------------------------------------
create table policy (
  version int primary key,
  effective_from timestamptz not null,
  -- Only what differs from the defaults in server/src/policy.ts.
  doc jsonb not null,
  published_by text not null,
  created_at timestamptz not null default now()
);
insert into policy values (1, '2026-01-01', '{}', 'build');

create table experiment (
  key text primary key,
  arms text[] not null,
  starts_at timestamptz not null,
  ends_at timestamptz
);

create table learning (
  id text primary key,
  question text not null,
  policy_before int not null references policy,
  policy_after int not null references policy,
  n int not null,
  effect text not null,
  decision text not null,
  saved_query text not null,
  at timestamptz not null
);

create table idempotency (
  actor text not null,
  key text not null,
  capability text not null,
  request_hash text not null,
  body jsonb,
  at timestamptz not null,
  primary key (actor, key)
);

create table rate_bucket (
  owner text not null,
  bucket text not null,
  tokens double precision not null,
  at timestamptz not null,
  primary key (owner, bucket)
);

create table job_run (
  id text primary key,
  job text not null,
  market_id text not null references market,
  as_of timestamptz not null,
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  changed int,
  error text
);
create index on job_run (job, market_id, as_of desc);

create table domain_event (
  id text not null,
  at timestamptz not null,
  type text not null,
  market_id text,
  player_id text,
  match_id text,
  offer_id text,
  req_id text not null,
  policy_version int not null,
  props jsonb not null,
  primary key (id, at)
) partition by range (at);
create index on domain_event (player_id, at);
create index on domain_event (type, at);
create table domain_event_rest partition of domain_event default;

create table audit_event (
  id text not null,
  at timestamptz not null,
  source text not null check (source in ('player', 'operator', 'clock', 'talk', 'agent')),
  actor text not null,
  market_id text,
  capability text not null,
  subject text,
  req_id text not null,
  props jsonb not null,
  primary key (id, at)
) partition by range (at);
create table audit_event_rest partition of audit_event default;

-- Monthly partitions, made ahead of time by the daily job.
create function ensure_partitions(as_of timestamptz) returns void language plpgsql as $$
declare m date; t text; n text; late boolean;
begin
  for i in 1..2 loop
    m := date_trunc('month', as_of at time zone 'utc')::date + (i || ' month')::interval;
    foreach t in array array['domain_event', 'audit_event'] loop
      n := t || '_' || to_char(m, 'YYYY_MM');
      -- A month that already has rows in the rest stays there: it can't have a partition of its own any more.
      execute format('select exists (select from %I where at >= %L and at < %L)', t || '_rest', m::timestamp at time zone 'utc', (m + interval '1 month')::timestamp at time zone 'utc') into late;
      if to_regclass(n) is null and not late then
        execute format('create table %I partition of %I for values from (%L) to (%L)',
          n, t, m::timestamp at time zone 'utc', (m + interval '1 month')::timestamp at time zone 'utc');
        execute format('alter table %I enable row level security', n);
      end if;
    end loop;
  end loop;
end $$;

-- One allowance per owner per action, refilled steadily. Returns false when it is used up.
create function take_token(who text, what text, capacity double precision, per_hour double precision, as_of timestamptz)
returns boolean language plpgsql as $$
declare left_over double precision;
begin
  insert into rate_bucket as b values (who, what, capacity, as_of) on conflict (owner, bucket) do nothing;
  select least(capacity, tokens + greatest(0, extract(epoch from as_of - at)) / 3600 * per_hour) into left_over
    from rate_bucket where owner = who and bucket = what for update;
  if left_over < 1 then
    update rate_bucket set tokens = left_over, at = greatest(at, as_of) where owner = who and bucket = what;
    return false;
  end if;
  update rate_bucket set tokens = left_over - 1, at = greatest(at, as_of) where owner = who and bucket = what;
  return true;
end $$;

-- "What did this Player experience at 6:02pm Thursday" in one query.
create view player_timeline with (security_invoker = true) as
  select player_id, at, 'event' as kind, type as what, req_id, match_id, props from domain_event where player_id is not null
  union all
  select player_id, created_at, 'message', template || ' (' || channel || ', ' || state || ')', origin_req_id, null, params
    from notification_delivery where player_id is not null
  union all
  select player_id, at, 'support', capability, '', null, jsonb_build_object('seconds', seconds, 'cause', cause)
    from support_minutes where player_id is not null
  union all
  -- An error is sent by a phone and not by a person; the request it names is theirs.
  select e.player_id, c.at, 'problem', c.message, c.about_req_id, null, jsonb_build_object('screen', c.screen, 'build', c.build)
    from (select distinct player_id, req_id from domain_event where player_id is not null) e join client_error c on c.about_req_id = e.req_id;

-- Closed to Supabase's public data API -----------------------------------------------------------
do $$ declare t record; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('alter table public.%I enable row level security', t.relname);
  end loop;
end $$;
revoke all on all tables in schema public from public;
revoke execute on all functions in schema public from public;
alter default privileges revoke execute on functions from public;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all functions in schema public from %I', r);
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke all on functions from %I', r);
    end if;
  end loop;
end $$;
