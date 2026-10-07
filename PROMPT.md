# Places — Build Brief

> Working title: **Places**. NYC-first social map. Pin every spot you've been, score it 0–10, see your friends' places, dare them to try yours, and see what the whole city ranks on top.

You are a solo full-stack developer who is equally strong in backend/data architecture and in UI/UX design and implementation. You are building this from zero to a TestFlight-ready v1. Optimize for: (1) a product that feels instant and simple, (2) a data model that won't need to be rewritten when it grows, and (3) a codebase that AI coding agents can extend safely without breaking things.

---

## 1. The product in one breath

Open the app and you're looking at a map of **your** NYC. Every place you've been is a pin, colored by the 0–10 score you gave it. Long-press to drop a new one. Every place is labeled with its neighborhood. Follow friends to see their maps. Dare a friend to try a spot. A citywide leaderboard ranks places by everyone's scores. On any friend's map, one tap shows the places you have in common and how well your tastes match.

**Why it sticks:** your map is a growing record of yourself (you want to keep filling it), friends' maps give you a reason to come back, dares pull you out into the city and back into the app, and the leaderboard gives everyone something to argue about.

## 2. Competitive context (do not build a clone)

- **Corner** (NYC, ~$7.5M raised, ~250K users): saved-places map + follow + algorithmic "trending." No public leaderboard, no dares, no taste match.
- **Quest by Loop**: city map + rank + follow. No dares, no leaderboard.
- **Mapstr**: personal tagged map, follow friends. Not social beyond that.
- **Beli**: restaurant-only ranking. **We are explicitly NOT Beli**: no pairwise "which did you like more" ranking flow, no restaurant-only scope. Any spot counts: a bar, a park bench, a view, a bodega.

Our edges: **public places leaderboard (citywide + per neighborhood)**, **friend dares with a record**, **places in common + taste match**, **neighborhood as a first-class label**, **map-first simplicity**.

---

## 3. UX spec

### Design principles
- **It should feel like Apple Maps / Google Maps.** Full-bleed native map, a floating search bar at the top, a draggable bottom sheet with three heights (peek / half / full), a recenter button, standard pinch/rotate/tilt gestures. People already know how to use this. Don't invent new map interactions.
- **The map is the app.** Every view is the same map with a different layer of places on it. Users learn one screen.
- **Pinning is press-and-hold, like dropping a pin in Apple Maps.** Hold → pin drops with haptic → name it → score it → done.
- **No diagrams, ever.** No Venn circles, charts, or infographics in the UI. Information is shown through pin colors, short text, and numbers.
- **Nothing hidden behind settings that should be on the map; nothing on the map that should be hidden.** Restraint over features.
- **Instant.** Your own pins render from local cache before any network call. Score edits are optimistic.

### Navigation: swipeable headers, one map
- **No bottom tab bar.** Three text headers at the top of the screen, like TikTok's "Following · For You": **Mine · Friends · Discover**. The active header is bold with a short underline; the others are muted.
- **Switch by tapping a header or swiping horizontally on the header strip or the bottom sheet.** Swiping on the map itself always pans the map; never hijack map gestures.
- **One map, three layers.** There is a single mounted map. Switching headers swaps the data layer on top of it and **keeps the camera exactly where it is**, so you look at the same block through your eyes, your friend's, or the city's. The markers cross-fade (150 ms); the map never reloads.
- **Dares** live behind an inbox icon top-right with an unread badge, not a tab. **Profile** is your avatar top-left.
- Search bar sits under the headers and searches whatever layer is active.

**Mine (home, launch screen)**
- Opens zoomed in on the user's current location (blue dot), like opening Apple Maps. Search bar floats at the top ("Search your places"); recenter button bottom-right.
- **Place markers, not teardrop pins.** Each place renders like a native Apple/Google Maps POI label: a small round **category icon** (coffee cup, fork and knife, museum columns, glass, tree, bag…) with the **place name** next to it, e.g. `☕ Devoción`. Score is shown by the icon circle's color: 0–3 red, 4–6 amber, 7–8 green, 9–10 gold (the name text stays neutral and readable). "Want to try" places (saved, accepted dares) use a gray outlined icon.
  - **Zoom-aware labels, like the native maps:** zoomed out → icon only (clustered into a count bubble when dense); zoomed in → icon + name. When labels would collide, show names for higher-scored places first and hide the rest's names until the user zooms in.
  - **Score badge** (small number, e.g. `9`) appears on the icon only when zoomed all the way in or when the place is selected.
  - Selected marker grows slightly and lifts, as in Apple Maps.
- **Dropping a pin (the core action):**
  1. The user pans/zooms the map to the spot, then **presses and holds the exact point on the map** they want. The pin goes where their finger is, not on their GPS location. This is the only way to drop a pin; there is no `+` button.
  2. A pin drops at that exact point with a haptic tap (the map's `onLongPress` coordinate); the bottom sheet rises to half height.
  3. **Name** field (required), keyboard already open. The user types whatever they call it: "Lucali," "the good bench at Domino Park."
  4. **Category** (required, one tap): a single row of icon chips: Food · Coffee · Bar · Museum · Park · Shop · View · Other. Pre-selected by guessing from the name (from the matched nearby place if there is one, otherwise a small keyword map: "Joe Coffee" → Coffee, "MoMA" → Museum; default Other); the user can change it with one tap.
  5. **Address** (optional), pre-filled by reverse-geocoding the **pin's** coordinates (not the user's GPS position) (`expo-location` `reverseGeocodeAsync`), e.g. "575 Henry St, Brooklyn." The user can edit or clear it.
  6. **Neighborhood** is shown automatically ("Carroll Gardens"), not editable.
  7. **Score** 0–10 (large slider with number readout) → `Save`. Done.
  - If a known place already exists within ~40 m, show a single quiet suggestion row above the name field: "Lucali · 12 friends pinned this." Tapping it fills the name and links to that canonical place. Ignoring it creates a new place. This keeps places deduplicated without making the user search.
  - The user can drag the pin to adjust its position before saving, like Apple Maps.
- Tap a pin → bottom sheet like an Apple Maps place card: name, address, neighborhood, your score (slider, editable anytime), optional short note, "Dare a friend."
- Filter chips under the search bar: neighborhood and category (Coffee, Food, Bar…), like the category chips in Google Maps.
- Avatar in top-left → profile: **"143 places · 22 neighborhoods"**, breakdown by neighborhood, settings.

**Friends: your map on top of theirs**
- Under the headers, a horizontal row of friend avatars (most recently active first). Tap one, or swipe the row, to switch friends. The selected avatar is ringed in that friend's color.
- One line under the row: **"Maya · 23 in common · 81% match."** Nothing else.
- **The map shows your places and theirs together, in three marker styles.** In this view, color means *whose place it is*, not score (score color is only used on Mine):
  - **Shared places (you've both been):** the hero. One consistent bold color (the app's accent), filled, 1.25× size, white category icon, and the name is **always** shown (top label priority). When you switch to a friend, shared markers pop in one after another with a small spring and a light haptic tick each, so the overlap literally lands in your hand. Tap → "You 9 · Maya 8."
  - **Their places only:** medium, in the friend's color, tinted fill. These are the discoveries. Tap → **Want to try** or **Dare someone**.
  - **Your places only:** small and quiet, in your color, outlined, names hidden until zoomed in. They're context, not the point.
- Tap the one-line summary to fit the camera to all shared places.
- **Everyone** (first avatar in the row): all friends' places at once, each marker showing a tiny avatar stack of who's been ("Maya +3"). Places 3+ friends have scored ≥ 8 get the accent treatment. Activity strip in the bottom sheet: "Maya scored Lilia a 9 · Williamsburg."
- No toggles, no legend screens, no diagrams. A first-time coach mark explains the three styles once, in one sentence.

**Discover**
- **Top Places**: leaderboard, citywide or per neighborhood (picker). Shown as a ranked list with a "show on map" toggle.
- **Trending this week**: biggest score/activity gains in the last 7 days.
- **Near you**: top-ranked places within walking distance.
- (v1.1) **"Rated highly by people with your taste"**: taste-match-weighted recommendations.

**Dares (inbox icon, top-right)**
- **Received**: open / completed. **Sent**: open / completed. Record: **"Completed 14 / 20."**
- Accept a dare → becomes a hollow pin on My Map.
- Complete a dare → pin the place and score it (that's the only completion action). The friend who dared you gets a push: "Robert took your dare: Lucali → 9."
- Dare a non-user → share link (SMS/iMessage). Opening it → install → sign up → the dare is waiting. **This is the primary growth loop.**

### Scoring rules
- Integer 0–10, one score per user per place. Always editable. Leaderboard uses each user's **current** score only. Score history is stored but **not** shown to other users in v1.

### Places in common / taste match (v1 scope, keep it to two numbers)
- **Places in common** = count of places both users have scored.
- **Taste match** = `round(100 × (1 − mean(|scoreA − scoreB|) / 10))` over shared places. Show `—` until ≥ 3 shared places.
- Do **not** build agree/disagree lists, shared-place detail views, or a standalone overlap screen in v1. The Friends map *is* the overlap view.

### Visual design
- Clean, confident, NYC: the native Apple/Google map as-is (no custom map style), with category markers on top. **Color rule:** on Mine, marker color = score; on Friends, marker color = whose place (shared = accent, theirs = friend color, yours = your color); each user picks their color from a fixed, colorblind-safe palette at signup; one bold accent color; a grotesk display font; generous touch targets; haptics on drop pin / score commit / dare complete.
- Dark mode supported from day one (map style + tokens).
- Design tokens in one file (`src/theme/tokens.ts`); no hard-coded colors in components.

---

## 4. Tech stack

| Layer | Choice | Why |
|---|---|---|
| App | **Expo (SDK 57) + Expo Router + TypeScript** | Same stack as Shake On It; reuse auth, push, and invite patterns |
| Map | **react-native-maps** with the platform default provider: **Apple Maps on iOS, Google Maps on Android** | The app literally *is* Apple Maps / Google Maps underneath, so it looks and feels native with zero styling work. MapKit is free. Clustering via `supercluster`; custom pin views memoized with `tracksViewChanges={false}` for performance. (Fallback if we outgrow it: @rnmapbox/maps.) |
| Bottom sheet | **@gorhom/bottom-sheet** | Apple Maps–style draggable sheet with detents |
| Address | **expo-location `reverseGeocodeAsync`** on the dropped pin's coordinates | Free platform geocoder; pre-fills the optional address |
| Dedup | Postgres: places within 40 m (`ST_DWithin`) + name similarity (`pg_trgm`) | Suggests an existing canonical place without any paid POI API |
| Backend | **Supabase**: Postgres + **PostGIS**, Auth (phone OTP + Apple), RLS, Realtime, Edge Functions, Storage, `pg_cron` | One system for data, auth, jobs, and APIs |
| Neighborhoods | **NYC 2020 Neighborhood Tabulation Areas (NTA)** polygons from NYC Open Data loaded into PostGIS, with a friendly display-name override table ("Bed-Stuy" not "Bedford-Stuyvesant (West)") | Point-in-polygon at insert time; deterministic, free, offline |
| Local cache | `expo-sqlite` (or TanStack Query persisted) | Own pins render instantly offline |
| Data fetching | **TanStack Query** | Caching, optimistic updates, retries |
| Push | `expo-notifications` + Expo push service via edge function | Dares, friend completed your dare, new follower |
| Deep links | Expo Linking + universal links on a tiny invite site | Dare-to-non-user loop |
| Analytics | PostHog | Track the loops in §8 |

---

## 5. Data architecture

### Principles
- **Postgres is the source of truth; the app is a cache.** All derived numbers (leaderboard, counts, taste match) are computed in SQL, never in the client.
- **Places are canonical and deduplicated.** Users score *places*, not coordinates. Two people pinning Lucali must hit the same `places.id`.
- **Write path is cheap; read path is precomputed** where it's hot (leaderboard), computed on demand where it's per-pair and small (taste match).
- **RLS on every table.** No service-role key in the client, ever.

### Schema (core)

```sql
-- extensions: postgis, pg_cron, pg_trgm

profiles (
  id uuid pk references auth.users,
  handle text unique not null,
  display_name text,
  avatar_url text,
  created_at timestamptz default now(),
  is_private boolean default false            -- v1: public by default
)

neighborhoods (
  id serial pk,
  nta_code text unique,                       -- e.g. BK0101
  name text not null,                         -- friendly name
  borough text not null,
  geom geography(MultiPolygon, 4326) not null
)  -- GIST index on geom

places (
  id uuid pk default gen_random_uuid(),
  created_by uuid references profiles,        -- first user to drop it
  name text not null,                         -- user-typed name (trigram index for dedup)
  category text not null,                     -- enum: food|coffee|bar|museum|park|shop|view|other (Postgres enum place_category)
  location geography(Point, 4326) not null,   -- GIST index
  neighborhood_id int references neighborhoods,  -- set by trigger (ST_Covers)
  address text,                               -- optional; pre-filled by reverse geocoding the pin
  created_at timestamptz default now()
)

visits (                                      -- "I've been here" + score; one row per user per place
  user_id uuid references profiles,
  place_id uuid references places,
  score smallint not null check (score between 0 and 10),
  note text check (char_length(note) <= 280),
  verified boolean default false,             -- device was within ~150m when first pinned
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  primary key (user_id, place_id)
)  -- index on (place_id), (user_id, updated_at desc)

score_history (                               -- append-only, written by trigger on visits insert/update
  id bigserial pk, user_id uuid, place_id uuid, score smallint, at timestamptz default now()
)

want_to_try (
  user_id uuid, place_id uuid, source text,   -- 'friend' | 'discover' | 'dare'
  created_at timestamptz default now(),
  primary key (user_id, place_id)
)

follows (
  follower_id uuid, followee_id uuid,
  created_at timestamptz default now(),
  primary key (follower_id, followee_id)
)  -- index on (followee_id)

dares (
  id uuid pk default gen_random_uuid(),
  from_user uuid not null references profiles,
  to_user uuid references profiles,           -- null until a non-user signs up via invite
  invite_code text unique,                    -- for non-users
  place_id uuid not null references places,
  message text check (char_length(message) <= 140),
  status text not null default 'open',        -- open | accepted | completed | declined | expired
  created_at timestamptz default now(),
  completed_at timestamptz,
  completion_score smallint
)  -- index on (to_user, status), (from_user, status)

activity (                                    -- fan-out-on-read feed source
  id bigserial pk,
  actor_id uuid, kind text,                   -- 'visit' | 'rescore' | 'dare_sent' | 'dare_completed' | 'follow'
  place_id uuid, target_user uuid, payload jsonb,
  created_at timestamptz default now()
)  -- index on (actor_id, created_at desc)
```

### Triggers & functions
- `places_set_neighborhood` (BEFORE INSERT/UPDATE on `places`): `neighborhood_id = (select id from neighborhoods where ST_Covers(geom, NEW.location) limit 1)`.
- `visits_after_write`: append to `score_history`; insert `activity` row; if an open/accepted dare exists for (user, place) → mark completed, set `completion_score`, enqueue push.
- `rpc_nearby_places(lat, lng)` → up to 3 existing places within 40 m of the dropped pin, ranked by distance and visitor count. Powers the quiet "Is this Lucali?" suggestion.
- `rpc_pin_place(name, address, lat, lng, score, existing_place_id?, device_lat?, device_lng?)`: if `existing_place_id` is given, link to it; otherwise create a new place at the exact pin coordinate → upsert visit → compute `verified` (device within ~150 m of the pin). **One RPC, one round trip** for the most important action in the app.
- `rpc_overlap(other_user uuid)` → `{ only_me int, both int, only_them int, taste_match int|null }` plus the three id lists. Single query using a FULL OUTER JOIN of the two users' visits. Respects RLS (can only call for users you can see).
- `rpc_map_pins(user_ids uuid[], bbox)` → GeoJSON FeatureCollection for the viewport. The client clusters it with `supercluster` and renders markers.

### Leaderboard
- Rank by **Bayesian average** so one 10/10 can't top the city:
  `rank_score = (v × R + m × C) / (v + m)` where `R` = place mean score, `v` = number of eligible scores, `C` = citywide mean, `m` = 5 (tune).
- **Eligible scores only** (anti-gaming): account age ≥ 7 days AND (`verified = true` OR the user has ≥ 10 visits). Store the eligibility rule in one SQL function so it can be tuned.
- Materialized views `leaderboard_city` and `leaderboard_neighborhood`, refreshed every 10 min via `pg_cron` (`REFRESH MATERIALIZED VIEW CONCURRENTLY`).
- **Trending** = change in rank_score plus new eligible visits over a rolling 7 days, from `score_history`.

### RLS sketch
- `profiles`: readable by all authenticated; writable by self.
- `visits`, `want_to_try`: readable by self, by followers (if the profile isn't private), and via aggregate-only views/RPCs for the leaderboard; writable by self.
- `dares`: readable by `from_user` or `to_user`; insert as `from_user = auth.uid()`; `to_user` may update status.
- `follows`: insert/delete as self.
- Write **pgTAP tests** for every policy.

### Scale notes (honest)
- At NYC launch scale (≤100K users, ≤5M visits), plain Postgres + PostGIS + GIST indexes + materialized views is plenty. Don't add Redis, queues, or a separate search service until metrics demand it.
- Feed is fan-out-on-read (`activity where actor_id in (followees) order by created_at desc limit 50`) — fine until users follow thousands of people.
- Map payloads: always bbox-filtered and clustered; cap features per response; your own pins come from the local cache.

---

## 6. Agent-optimized codebase (build it so AI agents can extend it safely)

This project will be built and extended largely by AI coding agents. Structure it so an agent with no prior context can make a correct change.

- **`CLAUDE.md` / `AGENTS.md` at the root**: product summary (one paragraph), stack, folder map, commands (`dev`, `typecheck`, `lint`, `test`, `db:reset`, `db:types`), conventions, and a "never do" list (never use the service key in the app, never compute leaderboard math client-side, never edit a migration that has already been applied).
- **Monorepo layout:**
  ```
  places/
    CLAUDE.md
    PROMPT.md               # this file
    app/                    # Expo app
      src/app/              # expo-router routes (one map screen with Mine/Friends/Discover layers, dares inbox, profile)
      src/features/<name>/  # pins, scoring, friends, overlap, leaderboard, dares, profile
      src/components/       # shared UI (MapView wrapper, BottomSheet, ScoreSlider, Chip)
      src/lib/              # supabase client, query keys, geo utils
      src/theme/tokens.ts
    supabase/
      migrations/           # single source of truth for schema
      functions/            # edge functions: push-dispatch, invite-resolve
      seed.sql              # NYC NTAs + ~300 real places + 20 fake users with visits/follows/dares
      tests/                # pgTAP: RLS + RPCs + leaderboard math
    invite-site/            # universal-link landing for dare invites
  ```
- **Feature folders own everything for a feature** (screen, hooks, queries, types, tests) so changes stay local.
- **Generated DB types** (`supabase gen types`) are committed and imported everywhere; the build fails if they drift.
- **Every RPC has a pgTAP test; every pure function (taste match, pin color, Bayesian rank) has a unit test** — agents use these as guardrails.
- **Mock mode** (`EXPO_PUBLIC_MOCK=1`): the app runs against seed-shaped local fixtures with no network, so UI work never blocks on backend.
- **Rich seed data** so every screen has something real to show on first run (NYC neighborhoods, real places, friends with overlap, open dares).
- **Small, vertical milestones with acceptance criteria** (below). An agent finishes one, runs `typecheck && lint && test`, and stops.

---

## 7. Milestones

**M0: Skeleton.** Expo + router + swipeable Mine/Friends/Discover headers over one native map (react-native-maps) + tokens, zoomed in on the user's location. Supabase project, PostGIS, migrations, seed, generated types, CLAUDE.md.
✅ App launches to a map at the user's location; `db:reset` produces a seeded DB; CI script passes.

**M1: Pin + score.** Press-and-hold anywhere on the map → pin drops at that exact point → name (required) + reverse-geocoded address (optional) + nearby-place suggestion → score → `rpc_pin_place`. Draggable pin before save. Score-colored pins, pin sheet with editable score, neighborhood auto-label, local cache, optimistic updates.
✅ Pin lands exactly under the finger at any zoom; address pre-fills for the pin point, not the GPS point; pin 5 places in under 60 seconds total; kill the app offline and pins still render; neighborhood correct for 20 test coordinates across all 5 boroughs.

**M2: Auth + profiles + follows.** Phone OTP + Sign in with Apple, handle picker, contacts-based "find friends," follow/unfollow, profile counts (places · neighborhoods).
✅ Two test accounts can follow each other and see each other's pins.

**M3: Friends layer.** Avatar row, Everyone view with avatar stacks, activity strip, single-friend overlay with shared / theirs / yours marker styles, staggered pop-in of shared markers, "N in common · X% match" line.
✅ `rpc_overlap` matches hand-computed results on seed data; switching friends keeps the camera still and re-renders markers in < 200 ms.

**M4: Dares.** Send a dare from any pin, dares inbox with record, accept → hollow pin, auto-complete on pin+score, push notifications, invite link for non-users.
✅ Full loop on two devices, plus non-user invite → install → dare waiting after sign-up.

**M5: Discover + leaderboard.** Materialized views, Bayesian rank, eligibility rule, citywide/neighborhood picker, trending, near you.
✅ A place with one 10/10 does not outrank a place with forty 8.5s; the cron refresh runs.

**M6: Polish + ship.** Haptics, empty states (first-run: "Drop your first pin"), dark mode, onboarding (location permission → pin 3 places you love → find friends), PostHog events, EAS build, TestFlight.

---

## 8. What makes it sticky — instrument these loops

| Loop | Trigger | Metric |
|---|---|---|
| Record-keeping | "Pin where you are?" prompt when the user lingers somewhere they haven't pinned (opt-in, v1.1) | pins per user per week |
| Friend curiosity | Friend pins or rescores a place | Friends-layer opens per week |
| Dares | Dare received, push | dare acceptance %, completion %, time to complete |
| Viral invite | Dare to a non-user | invites sent → installs → sign-ups (K-factor) |
| Status | Your place hits Top 10 in a neighborhood; "you've pinned 20 neighborhoods" | leaderboard views, shares |
| Taste | "81% taste match with Maya" | follows created from overlap views |

**North-star metric:** weekly active pinners (users who pinned or rescored ≥ 1 place in the last 7 days).

## 9. Out of scope for v1
Photos/video on pins, comments threads, DMs, lists/collections, business accounts/claims, cities other than NYC, agree/disagree breakdowns in overlap, public score history, web app.

## 10. Risks to design for now
- **Leaderboard gaming** → eligibility rule + Bayesian average + `verified` flag from day one.
- **Location privacy** → we store places a user *chose* to pin, never a location trail. Device coordinates are used only to compute `verified` and are not stored.
- **Cold start** → seed onboarding asks for 3 favorite places immediately; Discover is useful even with zero friends; dares bring friends in.
- **Duplicate places** ("Lucali" vs "lucali pizza" 10 m apart) → nearby suggestion at pin time + a periodic merge job (same 40 m radius + trigram similarity > 0.6) that re-points visits to one canonical place.
