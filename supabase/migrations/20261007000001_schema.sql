-- Places: core schema. Migrations are the source of truth; never edit one that has been applied.

create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create type place_category as enum ('food', 'coffee', 'bar', 'music', 'museum', 'park', 'view', 'shop', 'other');
create type visit_status as enum ('been', 'want');
create type follow_status as enum ('pending', 'accepted');
create type dare_status as enum ('open', 'accepted', 'completed', 'declined', 'expired');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9._]{2,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text,
  color smallint not null default 0 check (color between 0 and 5), -- index into the colorblind-safe palette
  follow_approval boolean not null default true,                  -- approve-to-follow by default (DESIGN §4)
  moved_in_on date,                                               -- "Your New York · since June"
  created_at timestamptz not null default now()
);

-- NYC 2020 Neighborhood Tabulation Areas with friendly names ("Bed-Stuy").
create table neighborhoods (
  id serial primary key,
  nta_code text unique not null,
  name text not null,
  borough text not null,
  geom geography(MultiPolygon, 4326) not null
);
create index neighborhoods_geom_idx on neighborhoods using gist (geom);

-- POI directory for "What's here?": NYC extract of the Foursquare Open Source
-- Places dataset (Apache-2.0), loaded by scripts, read-only to clients.
create table pois (
  id text primary key,                 -- fsq_place_id
  name text not null,
  category place_category not null,
  location geography(Point, 4326) not null,
  address text
);
create index pois_location_idx on pois using gist (location);

-- Canonical places. Users score places, not coordinates.
create table places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80), -- most common visitor name (nightly job)
  category place_category not null,
  location geography(Point, 4326) not null,
  neighborhood_id int references neighborhoods,
  address text,
  poi_id text unique references pois,       -- set when picked from "What's here?"
  merged_into uuid references places,       -- dedupe job re-points visits, then sets this
  created_by uuid references profiles on delete set null,
  created_at timestamptz not null default now()
);
create index places_location_idx on places using gist (location);
create index places_name_trgm_idx on places using gin (name gin_trgm_ops);

-- One row per person per place: been (with a score) or want to go.
create table visits (
  user_id uuid not null references profiles on delete cascade,
  place_id uuid not null references places on delete cascade,
  status visit_status not null default 'been',
  score smallint check (score between 0 and 10),
  name_given text check (char_length(name_given) <= 80), -- what this person called it
  visit_count int not null default 1 check (visit_count >= 0),
  first_visited_on date,
  verified boolean not null default false, -- device was within 150 m when scored; device coords never stored
  only_me boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, place_id),
  check ((status = 'been') = (score is not null))
);
create index visits_place_idx on visits (place_id);
create index visits_user_updated_idx on visits (user_id, updated_at desc);

-- The journal: dated lines per place. Private unless shared.
create table thoughts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  place_id uuid not null references places on delete cascade,
  visited_on date not null default current_date,
  body text not null check (char_length(body) between 1 and 500),
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('english', body)) stored
);
create index thoughts_user_place_idx on thoughts (user_id, place_id, visited_on desc);
create index thoughts_search_idx on thoughts using gin (search);

-- Append-only, written by trigger. Never shown to other users.
create table score_history (
  id bigserial primary key,
  user_id uuid not null,
  place_id uuid not null,
  score smallint not null,
  at timestamptz not null default now()
);
create index score_history_at_idx on score_history (at);

create table follows (
  follower_id uuid not null references profiles on delete cascade,
  followee_id uuid not null references profiles on delete cascade,
  status follow_status not null default 'pending',
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on follows (followee_id);

create table dares (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references profiles on delete cascade,
  to_user uuid references profiles on delete cascade,  -- null until a non-user signs up via the invite
  to_phone_hash text,                                   -- sha256 of E.164 number, for claiming after signup
  invite_code text unique,
  place_id uuid not null references places,
  message text check (char_length(message) <= 140),
  status dare_status not null default 'open',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  completion_score smallint check (completion_score between 0 and 10),
  check (to_user is not null or invite_code is not null)
);
create index dares_to_idx on dares (to_user, status);
create index dares_from_idx on dares (from_user, status);

-- Fan-out-on-read feed. Week granularity only: never "2 min ago" (DESIGN §3).
create table activity (
  id bigserial primary key,
  actor_id uuid not null references profiles on delete cascade,
  kind text not null check (kind in ('visit', 'rescore', 'dare_sent', 'dare_completed', 'follow')),
  place_id uuid references places on delete cascade,
  target_user uuid references profiles on delete cascade,
  week date not null default date_trunc('week', now())::date,
  payload jsonb not null default '{}'
);
create index activity_actor_idx on activity (actor_id, id desc);

create table push_tokens (
  user_id uuid not null references profiles on delete cascade,
  token text not null,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);
