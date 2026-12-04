# Places

NYC-first social map. Your map is your record of the city: every place you chose to add, with your 0–10 score and dated thoughts. Lay friends' maps over yours (shared places glow), dare friends to go places, and see what New York rates highest. Built for a young New Yorker who's new to the city and wants to remember where they've been and what they thought. It must feel like Apple Maps; never charts, Venn diagrams or infographic UI; not a restaurant ranker. Design rationale: [docs/DESIGN.md](docs/DESIGN.md).

## Where this is going

Pinky debuts in New York, then grows to any city and place in America, then globally (Robert, Oct 12, 2026). Build for that: New York is the first city, not the only one.

- Don't add new New York assumptions. A city fact (center, bounds, neighborhoods, sales tax, time zone, the name in copy) belongs in one city config, not inline. Existing ones are listed in docs/DESIGN.md "Beyond New York" for the expansion work.
- Keep data city-agnostic: places, visits, scores, friends and the AI's taste and friend data already work anywhere; directory data (POIs, neighborhoods) and the leaderboard are per city.
- Copy can say New York where it's about the launch city ("Your New York"), but generic UI ("Search to add a place") stays city-free.

## Design changes go by Robert

Every design change goes by Robert before it ships (Robert, Dec 2, 2026). That means anything he would see: layout, order, type size, spacing, color, icons, motion, copy and labels, or a new pattern. It applies even when the change is part of a fix (a clipping fix that shrinks a font is a design change).

- Propose before landing. Show it as phone screens (375x812 from the web preview), each choice with its why. Or build it behind a dev-only switch (like `?card=` in features/place/variants) so the current design keeps shipping.
- Don't change what ships until he says yes. If you have to commit before he answers, keep it behind the switch or on its own branch, and say plainly in the report what is waiting on him.
- List every design change in the report and on the dev board's "Needs you", as before → after.
- Once he decides, record it in docs/DESIGN.md with his name and the date.
- Purely technical changes he can't see (logic, tests, performance) don't need this.

## Layout

```
app/                    Expo SDK 57 + Expo Router + TypeScript (iOS first)
  src/app/              routes: (tabs)/ Home, Map (index.tsx, where the app opens), Friends; friend/[id]; welcome (first run); _layout
  src/components/       shared UI; map/ has PlacesMap (Apple Maps via react-native-maps; .web: MapLibre GL JS stand-in with style.ts)
  src/features/         add (press-and-hold flow), place (card), lens (face row), map (layer, overlay, openOnMap), sheet (panels), tabs (tab bar), location
  src/lib/              PURE logic, no RN imports: score, taste, rank, bubbles, labels, lens, poi, search, geo, neighborhoods, home, declutter
  src/data/             store (state + mock backend), seed fixtures, nearby (dev POI lookup), storage
  src/theme/            tokens.ts: every color, font, radius. No hard-coded colors in components.
  modules/              local native modules (Expo Modules, Swift), autolinked: apple-place-card (Apple Maps' place card)
supabase/
  migrations/           schema source of truth (never edit an applied migration; add a new one)
  tests/                pgTAP tests for RLS and RPCs (ai.test.sql: what the AI may see)
  functions/assistant/  Ask Pinky (Pinky+): index (door), fast (fast path), planner (full planner), ground (claim checks), skills/, eval/
docs/DESIGN.md          product + design decisions
docs/ARCHITECTURE.md    system map, trust boundaries, privacy matrix (who sees what, enforced where)
docs/SECURITY.md        threat model and findings register (keep both current with data changes)
```

## Commands (run from `app/`)

```bash
npm start              # Expo dev server (dev build needed for react-native-maps on device)
npm run web            # browser preview with the MapLibre stand-in map
npm run typecheck
npm run lint
npm test               # node --test on src/**/*.test.ts (pure lib only)
npm run check          # all three; run before calling anything done
npx expo install <pkg> # always, never npm install for RN/Expo packages
```

Ask Pinky (from `supabase/functions/assistant/`): `npx deno@2 check index.ts`, `npx deno@2 test --allow-read`; eval: `npx deno@2 run -A eval/run.ts --dry`. Skills `pinky-ai` and `pinky-ai-eval` (.claude/skills) cover deploys, privacy rules and the eval.

Database (needs Docker + Supabase CLI): `supabase start`, `supabase db reset`, `supabase test db`, `supabase gen types typescript --local > app/src/data/database.types.ts`.

## Conventions

- Mock mode is the default today: `src/data/store.ts` is the backend (seeded with Jess's first four months in NYC). The live Supabase backend implements the same `api` actions; screens only call `api.*` and read with `useStore(selector)`. Selectors must return stable references (raw state fields), derive with `useMemo`.
- `src/lib` stays pure TypeScript with `.ts` import extensions so `node --test` runs it without a bundler. Put math there and test it.
- Taste match and leaderboard math are computed in SQL in production (`overlap`, `leaderboard_city`). `lib/taste.ts` and `lib/rank.ts` are reference implementations for tests and mock mode: keep constants in sync with `supabase/migrations/*_functions.sql`.
- Zoom levels are Apple/Google (256 px tile) zoom everywhere. Both maps convert for MapLibre (512 px tiles: zoom - 1).
- On iPhone the map is Apple's (muted, POIs hidden) and Apple names the neighborhoods: we only add pins and, zoomed out, bubbles (counts + icons, no names). The web preview's stand-in style is components/map/style.ts (OpenFreeMap tiles; fonts are SDF glyphs from scripts/map in the Storage bucket `map`).
- Other tabs open things on the map with `openOnMap()` (features/map/openOnMap), never by duplicating map logic.
- Platform files: `Foo.tsx` is native, `Foo.web.tsx` is the web preview. Keep their props identical (see `components/map/types.ts`).
- Color encodes one thing per lens; ownership is also encoded by fill/size/label so it reads in grayscale. Person colors: pick a main color, then one of its eight shades, light to dark (`colorThemes` in tokens; Gray, the paper-to-ink ramp, first; new colors only appended, `MAIN_ORDER` sets the picker's hue order). `profiles.color` stores color * 8 + shade. Avatars glow softly in their color.
- Type is Hedvig Letters (one weight): the serif (`fonts.display`) for place and neighborhood names, big scores and your own words; the sans for everything else. Import `Text`/`TextInput` from `@/components/Text`, never from react-native; hierarchy is size and ink, never bold.
- Scores are 0.0–10.0 in tenths (you slide to 8.7). Show them with `formatScore`, color them with `heat`/`heatText`; no pink anywhere in the brand or UI, the logo's period included (it's ink); the one exception is Pink as a profile color people pick for themselves. The accent is the ink.

## Branches stay in sync (always)

Robert, Dec 3, 2026: "keep them up to date and synced. that should always be the case."

- `claude/live-backend` is the hub: App Store builds and updates come from it.
- Every working branch merges the hub in when its work starts and again before it reports done.
- Finished work goes into the hub the same day, then every other active branch merges the hub again. Finished means approved by Robert if it's a visible design change, and safe against the live database.
- Work that isn't ready yet stays on its own branch but still takes the hub in. That covers migrations not applied live, code that needs them, and designs Robert hasn't approved. No branch falls behind the hub.
- Merge, don't rebase. Resolve conflicts so both sides survive, then run `npm run check` before committing the merge.
- Never commit or stash another session's uncommitted files to get a merge through.
- Syncing includes GitHub (Robert, Dec 4: "Yes, push them"). After a sync, push every synced branch to `origin` (the private repo), fast-forward only. Never force-push. Never push `main`, which moves only by a PR.
- Scan what's about to go up for secrets and big data files before each push.
- Syncing never ships anything: an update (OTA), a build, or applying a migration each still needs Robert's OK.

## Dev board (keep it live)

Robert's dev board is the Artifact https://claude.ai/artifact/QHDXsT7fDheJkcTU6vwXDD: status, what needs him, the live demo, every app flow as phone screens, backend, branches, fixes. Keep it current (Robert, Oct 12, 2026): whenever a change lands that he would see in the app (a screen, copy, a flow) or that moves the status (backend, branches, TestFlight, his to-do list), update the board in the same piece of work, without being asked.

- Read it first (Artifact `action: "read"` with that URL), edit the saved copy, and republish to the same `url`. Never publish a new artifact for it.
- Screens are phone-size captures (375x812) from the web preview; retake the ones a change touched. Live flows use the test accounts (@anatest, @bentest, @camtest), never real people.
- Keep its facts true: commit counts, test counts, what's tested and what isn't.
- Post progress to its live feed as work lands (no republish needed): with `ArtifactData`, add a doc to collection `progress` (`at` ISO time, `kind` shipped | working | needs-you | blocked | note, `text`, `session` = your branch) and update `live/now` (`headline`, `detail`, `at`). Robert watches it as a desktop widget (the link with `#live`).
- Publishing omits `capabilities` so the feed's database stays. Another session may have published since your last read: read, merge, then publish.

## Never

- Never put the Supabase service key in the app.
- Never compute leaderboard ranks in the client for real data.
- Never store or show a location trail, a live location, or times finer than a week to other people.
- Never show other people a "Just me" place (visits.only_me) or anything attached to it: its notes, photos or score. The server enforces it (visit and note row rules, `private.place_hidden`, `private.photo_visible`); any new function that reads friends' data must check it too.
- Never expose an exact date or time of another person's through the API, even if the app only shows the week: column grants keep them out, and anything that returns other people's rows (an RPC, a view, a push) passes dates through `private.week_of`. Read friends' visits and notes with `sync_visits` / `sync_thoughts`, write notes with `save_thought` (docs/SECURITY.md S-06).
- Never let a new table or column reach other people without deciding its grants: PostgREST returns every readable column of a readable row. Creator ids and timestamps (`created_by`, `created_at`) stay server-side (S-01).
- Never let one person's action reach another across a block or without a follow: dares, follows, notes the AI reads, pushes (S-02, S-05). A note's photo lives in its author's own folder (S-04).
- Never add charts, Venn diagrams or infographic UI.
- Never edit `ios/` or `android/` (generated) or an applied migration.
- On Windows, always pass `encoding="utf-8"` in Python file I/O, and don't round-trip source files through PowerShell `Get-Content`/`Set-Content` (it corrupts UTF-8 and adds BOMs).
