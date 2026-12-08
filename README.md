# Pinky

A social map of New York. Your map is your record of the city: every place you've been, scored 0.0 to 10.0, with dated notes. Lay a friend's map over yours to see the places you share, dare friends to try a spot, and see what the city rates highest, citywide and by neighborhood.

iOS first, built with Expo. The web preview runs the same app on a MapLibre stand-in map.

## What's in here

| Folder | What it is |
|---|---|
| [`app/`](app/) | Expo SDK 57 + Expo Router + TypeScript. Apple Maps through `react-native-maps` on iPhone, MapLibre GL on web. |
| [`app/src/lib/`](app/src/lib/) | Pure TypeScript logic (scoring, taste match, ranking, geo, search, neighborhood labels) with `node --test` unit tests. |
| [`supabase/migrations/`](supabase/migrations/) | 13 Postgres migrations: schema, row-level security, RPC functions, PostGIS lookups, search. |
| [`supabase/tests/`](supabase/tests/) | pgTAP tests for the row-level security rules and RPCs. |
| [`supabase/functions/assistant/`](supabase/functions/assistant/) | Edge Function that answers questions about your map with Claude, using tool calls into the database. |
| [`scripts/fsq/`](scripts/fsq/) | Loader for about 242k NYC places from Foursquare's open places dataset. |
| [`scripts/neighborhoods/`](scripts/neighborhoods/) | Builds NYC neighborhood boundaries so every place gets a neighborhood label. |
| [`docs/`](docs/) | Product and design decisions ([DESIGN.md](docs/DESIGN.md)) and the brand book. |

## How the backend works

- **Locked down by default.** Every table has row-level security. The app reads and writes through RPC functions, so friends see your places but never a location trail or live location.
- **Server-side ranking.** Taste match between two people and the city leaderboard are computed in SQL. The TypeScript versions in `app/src/lib` are reference implementations used for tests and mock mode.
- **"What's here?"** Press and hold anywhere on the map and PostGIS finds the places within about 100 feet.
- **Search.** Fuzzy, accent-insensitive search (`pg_trgm` + `unaccent`) over the Foursquare load.

## Run it

```bash
cd app
cp .env.example .env     # EXPO_PUBLIC_MOCK=1 runs on seeded demo data, no backend needed
npm install
npm run web              # browser preview
npm start                # Expo dev server (a dev build is needed for Apple Maps on device)
npm run check            # typecheck + lint + tests
```

Local database (Docker + Supabase CLI): `supabase start`, `supabase db reset`, `supabase test db`.
