# Places — Design Doc v0.1

*Status: for Robert's review. No app code written yet. 2026-10-06.*

**One line:** Apple Maps, except the map is your record of New York (every place you chose to add, with your 0–10 score) and you can lay your friends' maps over it.

> **v0.2 (Oct 7):** Robert picked the user: a young New Yorker, new to the city, who wants to *remember where they've been and what they thought*. §11 reworks the layout and features around that, and supersedes earlier sections where they conflict.

---

## 1. What the field taught us

| Product | Steal | Avoid |
|---|---|---|
| **Apple Maps** (iOS 26) | Hold → pin drops → card slides up. Fine-tune by *moving the map under a fixed pin*. Compact card with one main action. Native label priority: when two collide the lower-priority one hides, and on a tie the one farther from screen center hides. | iOS 26 *Visited Places* auto-detects visits; it's patchy, opt-in, EU-blocked. We're manual and deliberate. |
| **Google Maps** | Long-press dropped-pin card. Collaborative list sharing in one tap. Our markers should hide the basemap's own label for the same spot. | Local Guides points → spam and point-farming. Timeline's March 2025 data loss → trust cost of server-only history. |
| **Corner** (NYC, ~250k users, $7.5M+) | Map shows only places people actually saved; import to fight cold start. | Our closest competitor, and it has no scores, no your-map-plus-a-friend's overlay, no taste match, no dares, no leaderboard. That's our wedge. |
| **Beli** (1.1M MAU) | A crisp number is addictive. | Pairwise "which was better?" chores, food-only, leaderboards ranking *people* by volume, streaks. |
| **Mapstr** | Follow someone's map like a profile; tag filters. | Solo bookmarking; little social pull. |
| **Snap Map** | Place Loyalty badges (Apr 2026): percentile from *verified repeat visits*, private by default, a signal that's hard to game. | 2017 backlash: anything that reads as "where people are now." |
| **Swarm** | Mayorships went from global to *friends-only* because global ones invited fake check-ins. | Check-in chores. |
| **Instagram Map** (Aug 2025) | — | Senators demanded it be pulled despite opt-in. **Lesson: never show live or "last active" location, never fine-grained times.** |
| **Partiful / Airbuds** | Link that works fully for non-users → install later (model for dares). Small-circle social is where Gen Z is. | — |

**Is "open to a map of your own places" new?** No. Mapstr and Corner do it, and Google draws your saved places on its main map. The innovation is the **score on every place + your map overlaid with a friend's + dares + a fair neighborhood leaderboard**. The familiar first screen is a feature: no tutorial needed.

---

## 2. Three directions for the core screens

All three share one full-bleed native map, a persistent Apple Maps-style bottom sheet, press-and-hold to add, and a camera that never moves when you switch what's on it.

### Direction A: "Lenses" (the founder's sketch)

```
┌─────────────────────────────┐
│ (me)  Mine · Friends · Disc. ✉│  ← text tabs, swipe the strip
│ [ Search your places      ]  │
│ (Coffee)(Food)(Bar)(Park)…   │
│                              │
│      ☕ Devoción             │
│              🍕 Lucali       │
│   🌳 Domino Park             │
│                         (◎)  │
│ ▔▔▔▔▔ sheet ▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔ │
└─────────────────────────────┘
Friends tab adds an avatar row + "Maya · 23 in common · 81% match"
```
- **Good:** three clear modes; cheap to explain.
- **Bad:** "Friends" is a two-step choice (tab, then which friend). Horizontal swipes on the strip and sheet compete with map panning and the sheet's own drag. TikTok tabs on top of a maps app feel borrowed, not native. Five rows of chrome cover the top of the map (avatar, tabs, search, chips, friend row).

### Direction B: "Faces" (recommended)

No tabs. The question the app answers is **"whose map am I looking at?"**, so the switcher is a row of faces in the sheet's peek state, right under search, where Apple Maps puts its search.

```
┌─────────────────────────────┐
│                         (◉)  │  ← map controls only
│      ☕ Devoción             │
│              🍕 Lucali  9    │
│   🌳 Domino Park             │
│                         (◎)  │
│ ╭───────── ── ────────────╮ │
│ │ 🔍 Search places          │ │  ← peek
│ │ (You•2) (Friends) (NYC)   │ │
│ │ (Maya) (Sam) (Jo) (Ari) → │ │
│ ╰───────────────────────────╯ │
└─────────────────────────────┘
Tap Maya → map shows your places + hers. Sheet line:
  "Maya · 23 in common · 81% match"
Tap NYC → top places for what's on screen ("Top in Greenpoint")
```
- **You:** your map. The badge (•2) means 2 dares waiting. Tap **You** again to open your profile card in the sheet (count, neighborhoods, dares, settings). No separate profile tab or inbox icon.
- **Friends:** everyone you follow at once; markers carry a tiny face stack ("Maya +3").
- **Individual faces:** your map overlaid with theirs.
- **NYC:** the leaderboard *for the area on screen*. Pan to Greenpoint and it's the best of Greenpoint, with the neighborhood name in the sheet header and a citywide toggle.
- Horizontal swipe only scrolls the face row, so it never fights the map. The camera stays put; markers cross-fade (~150 ms) and shared places pop in with a light haptic tick.
- **Good:** one control, one tap to any lens, Apple Maps grammar (search + sheet + map), thumb-reachable, the leaderboard is spatial instead of a separate list screen.
- **Bad:** the face row needs care at 50+ friends (sort by recent activity + search). "NYC" as a face is a new idea; it needs a city glyph, not a photo.

### Direction C: "One map, people in the cards"

Never switch lenses. Your map is always the map. Friends appear as small face dots *on your markers and on theirs* (e.g. "Maya ●" next to Lucali). You see a friend's full map by opening their profile, which pushes a separate map screen. Discover is a sheet section.
- **Good:** the most Apple-pure; zero modes.
- **Bad:** the overlap, our core magic, becomes buried and cluttered: every marker gains face dots, so Midtown turns to noise. Friend maps open as separate screens and lose the "same block through their eyes" moment.

### Recommendation: **B (Faces)**, keeping A's best idea (the camera never moves and layers cross-fade) and C's restraint (your own places are always present, just quiet on others' lenses).

---

## 3. Key interaction specs (for B)

**Adding a place: target 10 seconds.**
1. Press and hold the exact spot. Haptic, and a pin drops *at the touch point* (`onLongPress` coordinate, never GPS).
2. The sheet rises to half. Name field focused, keyboard up. Above it, at most one quiet suggestion: **"Lucali · 12 people added this"** (an existing place within 40 m, or Apple's own POI name for that spot). One tap fills it and links to it.
3. Category chips (Food · Coffee · Bar · Museum · Park · Shop · View · Other), pre-guessed from the suggestion or the name.
4. Address pre-filled by reverse-geocoding the **pin** (editable, optional). Neighborhood shown, not editable.
5. Score: one row of 0–10 tappable numbers (one tap, haptic per step, and you can drag across it). Faster than a slider and exact. Then **Save**.
6. "Move" (Apple's pattern): drag the map under a fixed pin before saving.

**Markers.** Round category glyph + name, never teardrops.

| Lens | Your places | Their places | Both |
|---|---|---|---|
| **You** | Glyph in category color + name + score in secondary weight: `🍕 Lucali 9` | — | — |
| **A friend** | Small, gray outline, unlabeled until zoomed in | Filled in **their** color, labeled | **Accent fill, 1.25×, white glyph, always labeled.** Tap → "You 9 · Maya 8" |
| **Friends** | Same as above | Filled + tiny face stack | Accent if 3+ friends scored it ≥ 8 |
| **NYC** | Quiet outline | — | Rank chip on the top 10 in view: `1 Lucali` |

- **Score is a number, not a color.** *Change from PROMPT.md*: red/amber/green/gold fails red-green colorblind users (about 1 in 12 men) and collides with person colors. Score instead drives **label priority and size**: 9–10 get a subtle ring and always keep their name, and 0–3 shrink and lose their name first. Your favorites literally rise out of the map.
- **Shared vs. theirs vs. yours is encoded three ways** (fill, size, label rule), not hue alone, so it reads in grayscale. Person colors come from an Okabe-Ito-based colorblind-safe palette, picked at signup.
- **Density:** cluster zoomed-out (count bubble), viewport-cull, and use iOS `displayPriority` (score, shared, rank) so Apple's engine hides colliding labels for us.

**Privacy surface.** Others never see times finer than "this week," never a live position, never a trail. Any place can be marked **Only me**.

---

## 4. Decisions on the open questions

| Question | Decision | Why |
|---|---|---|
| **Social graph** | Asymmetric follows with **approve-to-follow on by default** (one-tap approve / follow back). Overlap and taste match only between people who can see each other. | *Change from PROMPT.md (public default).* A map of the places you go reveals your home block and routine; the Instagram Map lesson. Friends find you via contacts, so approval costs a tap, not reach. The leaderboard still uses everyone's eligible scores anonymously. |
| **Place identity** | Canonical `places` rows. Dedupe at pin time (40 m + trigram, plus Apple POI ID on iOS when available). Each visit stores the name *you* typed; the place's public name is the **most common name among its visitors**. A nightly merge job handles near-duplicates. | No database searching for users. One troll can't rename Lucali. "lucali pizza" and "Lucali" converge. |
| **Taste match** | Compare each person's scores *relative to their own average*. `raw = 1 − mean(|dA − dB|)/4`, clamped to 0–1, then shrunk toward 50% when you share few places: `50 + (raw − 0.5)·n/(n+3)·100`. Show "—" under 3 shared. | *Change from PROMPT.md.* The sketch's formula puts almost every pair at 80–90% (scores bunch at 6–9), so the number means nothing. This one puts a random pair near 50% and genuinely similar taste in the 80s, and a generous scorer and a harsh one who agree on the *order* still match. Constants live in one SQL function with unit tests. |
| **Places in common** | Count of places both have scored (excluding "Only me"). | Simple, honest. |
| **Leaderboard** | (1) **Eligible raters only**: account ≥ 7 days and ≥ 5 places in ≥ 2 neighborhoods. (2) **Centre each rater** (subtract their shrunk personal bias), so an account that rates everything 10 adds ~no signal. (3) **Weight**: 1.0 if the score was made near the place (device within 150 m at pin time, never stored), 0.5 otherwise. (4) **Bayesian average** toward the city mean with m = 5. (5) Minimum 5 eligible raters citywide, 3 per neighborhood. Refreshed every 10 min. | A business's friends would need week-old accounts with varied histories, rating from the spot, *and* they get shrunk. One 10/10 never beats forty 8.5s. Rank places, never people (the Beli/Local Guides lesson). |
| **Cold start** | (1) Onboarding: "Add 3 places you love," and the map is instantly yours. (2) ~30 founding raters seed the NYC lens before launch; thin neighborhoods say "Not enough votes yet" honestly. (3) Dares to non-users open a real web page (Partiful model). (4) v1.1: import Google Maps saved places. | Day one works solo as a beautiful personal record; social and city layers fill in. |
| **Navigation** | Direction B. | §2. |
| **North star** | **Weekly active pinners** (added or rescored ≥ 1 place in 7 days), reported with the share who have ≥ 1 mutual follow. | Pinning is the input everything else (overlap, match, leaderboard) depends on; the social share shows whether it's the social product or a solo diary. |

---

## 5. Stack

Keep the reference stack: **Expo SDK 57 (RN 0.86) + Expo Router + TypeScript, Supabase (Postgres/PostGIS, RLS, edge functions, pg_cron), react-native-maps 1.27 with Apple Maps / Google Maps.** It's the same stack as shake-on-it on this machine.

- **Map: react-native-maps, but gated by a spike.** It's the only mature option with long-press on iOS *and* the real Apple Maps look; iOS `displayPriority` gives native label collision. Its weakness is that custom markers are live views on Apple Maps, and hundreds in Midtown may stutter. **First task of M0:** render 400 seed markers in Midtown and pass a gate of 60 fps pan on an iPhone 13 and a lens switch under 200 ms. If it fails → **Plan B: a small Expo Module over `MKMapView`** (native annotation views, clustering, fades). `expo-maps` is still alpha and has no iOS long-press, so it's ruled out. Mapbox breaks the Apple look.
- **Sheet:** @gorhom/bottom-sheet v5 (proven persistent, non-modal, Apple Maps-style). Spike `@expo/ui`'s native sheet at the same time; switch if it can stay up non-modally.
- **Data:** TanStack Query with a persisted cache (expo-sqlite), so your own places render offline and before any network call.
- **Borrowed from shake-on-it:** phone OTP and session storage, push-token RPCs, web invite completion, claiming waiting invites by phone after signup, and one `Api` interface with live and **mock** implementations (`EXPO_PUBLIC_MOCK=1`).
- **Not borrowed:** its schema lives only in the remote project (no migrations or types). Here, migrations are the source of truth, types are generated, and there are pgTAP tests. Add **Sign in with Apple** and **universal links** (shake-on-it has neither; dares need links that open the app).

---

## 6. Data model (Postgres, migrations = source of truth)

```sql
profiles      (id uuid pk → auth.users, handle unique, display_name, avatar_url,
               color smallint,            -- index into colorblind-safe palette
               follow_approval bool default true, created_at)
neighborhoods (id, nta_code unique, name /*friendly*/, borough, geom MultiPolygon) -- NYC 2020 NTAs
places        (id uuid, name /*derived: modal visitor name*/, category place_category,
               location geography(Point) /*GIST*/, neighborhood_id /*trigger ST_Covers*/,
               address, apple_place_id text unique null, merged_into uuid null,
               created_by, created_at)
visits        (user_id, place_id, pk(user_id, place_id),
               score smallint 0..10, name_given text, note ≤280,
               verified bool,             -- device within 150 m at pin time; coords discarded
               only_me bool default false, created_at, updated_at)
score_history (id, user_id, place_id, score, at)          -- append-only, trigger; never shown to others
saves         (user_id, place_id, source 'friend'|'nyc'|'dare', created_at)  -- "want to try"
follows       (follower_id, followee_id, status 'pending'|'accepted', created_at)
dares         (id, from_user, to_user null, to_phone_hash null, invite_code unique,
               place_id, message ≤140, status 'open'|'accepted'|'completed'|'declined'|'expired',
               created_at, completed_at, completion_score)
activity      (id, actor_id, kind, place_id, target_user, created_week date, payload) -- week granularity only
push_tokens   (user_id, token, platform)
-- materialized: leaderboard_city, leaderboard_neighborhood (pg_cron, 10 min)
```

**RPCs** (one round trip each, all RLS-respecting):
- `pin_place(...)` → link or create the place, upsert the visit, compute `verified`, complete any matching dare
- `nearby_places(lat, lng)` → up to 3 suggestions
- `map_layer(lens, bbox)` → markers tagged `mine|theirs|both|rank`
- `overlap(other)` → `{in_common, taste_match}` + ID sets
- `leaderboard(bbox|neighborhood, category?)`
- `send_dare` / `respond_dare`

**RLS:** visits visible to self and to accepted followers (minus `only_me`). Dares visible to the two parties only. Leaderboard is read via aggregate views only. No service key in the app. **pgTAP test per policy and RPC; unit tests for taste match, rank math, and marker priority.**

---

## 7. Plan (vertical slices, each with acceptance tests)

- **M0:** repo, CLAUDE.md, migrations, NYC seed (NTAs + ~300 real places + 20 fake users), mock mode, **map perf spike + gate**, sheet spike.
- **M1:** press-and-hold add, suggestions, markers, editable score, offline cache.
- **M2:** auth (phone + Apple), profiles, follows with approval, contacts.
- **M3:** face row, friend overlay, shared pop-in, in-common + match line.
- **M4:** dares, push, universal-link invites + web dare page.
- **M5:** NYC lens and leaderboard math.
- **M6:** onboarding, dark mode, PostHog loops, EAS → TestFlight.

---

## 8. Main risks

1. **Map performance with hundreds of custom markers on Apple Maps.** Spike first, with Plan B ready (native module). This is the biggest technical risk.
2. **Privacy perception.** Approve-to-follow, week-granular times, "Only me," no live location, plain copy on what's shared. One bad press cycle ends a social map.
3. **Empty leaderboard at launch.** Founding raters, honest thresholds, spatial "Top in view" makes small numbers still feel useful.
4. **Duplicate and garbage place names.** Pin-time suggestions, modal names, merge job; leaderboard requires ≥ 3–5 raters, so a joke name never surfaces.
5. **Gaming.** Eligibility + centering + proximity weight + shrinkage. Constants in one SQL function, so we can retune without a client release.
6. **Corner moves first** on scores or overlays. Our moat is the overlay feel + dares growth loop; ship M3–M4 fast.
7. **Android parity.** No `displayPriority` on Google Maps, so Android needs our own JS label culling. iOS first, Android "works."
8. **Dare invites via SMS.** Phone numbers are hashed for claiming; respect carrier and App Store rules on contact uploads (explicit opt-in, hash only).

---

## 9. Changes from PROMPT.md (summary)

1. Navigation: faces row in the sheet instead of Mine/Friends/Discover tabs.
2. Score shown as a number + size/priority, not red-to-gold color.
3. Taste match centred on each person's average and shrunk (the old formula clusters everyone at 80–90%).
4. Approve-to-follow by default instead of public.
5. Place name = most common visitor name; Apple POI ID used for dedupe on iOS.
6. Activity times coarsened to the week.
7. Score entry: a tappable 0–10 row instead of a slider.
8. Leaderboard adds rater centering and proximity weighting.
9. A map performance spike gates the library choice.

## 10. What I need from you

1. **Direction B (Faces)?** Or do you want A's tabs?
2. **Approve-to-follow by default**, or public as in the sketch?
3. **Score as a number** (dropping score colors): OK?
4. **Founding raters:** can you recruit ~30 NYC friends to rate ~20 places each before launch?

---

## 11. v0.2: built for the newcomer

### Who
**Jess, 23**, moved from Columbus to a Bushwick sublet in June for a first job. Goes out 3–4 nights a week on recs from coworkers, TikTok, a group chat of college friends who also just moved. Her problems:
- *"What was that bar with the red booths, LES-ish?"* Names are forgotten within a week.
- *"Was that pizza actually good or was I just hungry?"* Opinions fade even faster than names.
- *"I don't know where Greenpoint ends and Williamsburg starts."* She wants to stop feeling like a visitor.
- Her TikTok saves are 200 places deep and useless.

So the app is **a memory first, then a social map**. The score is the summary, and **the thought is the memory**.

### Layout (one screen, four layers of depth)

```
┌──────────────────────────────────┐
│ WILLIAMSBURG              (◉)(3D)│  ← live neighborhood title (crossfades as you pan)
│ 12 of your places                │
│                                  │
│        ☕ Devoción 9              │  ← your places only: Apple POIs hidden,
│                 🍸 Maison 7       │    base map muted so yours glow
│   ○ Lilia (want to go)           │  ← hollow = want to go
│                                  │
│ ╭──────────────────────────────╮ │
│ │ 🔍 Search places & thoughts   │ │  peek
│ │ (You•2) (Friends) (NYC) (Mo)… │ │
│ ├──────────────────────────────┤ │
│ │ Your New York · since June    │ │  half: recent thoughts, want-to-go
│ │ "get the cacio e pepe, sit at │ │
│ │  the bar" — Lilia · Sep 12    │ │
│ ╰──────────────────────────────╯ │
└──────────────────────────────────┘
```

1. **The map is yours alone.** Apple's own POIs are hidden and the base map is muted (`mutedStandard` on iOS, a matching muted style on Android). Only your places, and the people you choose, are on it. Nothing to filter out.
2. **A live neighborhood title** (top-left, large display type) updates as you pan: "WILLIAMSBURG · 12 of your places." It teaches the city's geography for free and is the most "I live here now" detail in the app.
3. **Zoomed out, places become neighborhood bubbles**, one per neighborhood, at the centre of your places there. Each shows **the count plus the 2–3 category icons that dominate it** (Greenpoint: ☕🍸 · 9; LES: 🍸🍕 · 14). Size grows gently with count. Zooming past the threshold (or tapping a bubble) **springs the bubble apart into its places**, which fly from the bubble centre to their real spots. Zooming back out pulls them home. This replaces grid clustering, which slices neighborhoods arbitrarily.
4. **Tap a place**: the camera flies in with a 45° tilt (buildings come up in 3D), the marker lifts, and the sheet rises with the card.

### Features, in priority order
1. **Press-and-hold to add (≈ 8 s).** The pin drops under your finger, then: name (with an "Is this Lucali?" suggestion) → **score row `Not yet · 0 … 10`** → **one line: "What did you think?"** → Save.
   - **"Not yet"** saves it as *want to go* (a hollow marker). That's the TikTok-saves problem solved in the same gesture, with no second flow.
   - As you scrub the score, a word answers back: 0 *never again*, 3 *meh*, 5 *fine*, 7 *good*, 8 *great*, 9 *obsessed*, 10 *perfect*.
   - The thought placeholder rotates: *what to order next time* / *who you were with* / *the vibe in five words*.
2. **Thoughts are a dated journal per place.** Every visit can add a line: "Sep 12: first date w/ J, sit at the bar. Oct 3: came back with mom, still perfect." The card shows them newest-first. **Been again** is one tap (count + optional new line + optional rescore). Thoughts are **private by default**, with a per-thought lock to share with friends.
3. **Search remembers for you.** Search covers place names *and your thoughts*: typing "red booth" finds the bar. This is the feature Jess would tell a friend about.
4. **Want to go → Been.** Hollow markers turn solid the moment you score them. Saving a friend's place or accepting a dare also lands it as a hollow marker.
5. **Faces row** (Direction B) for friends; **NYC** for the leaderboard of what's on screen.
6. **Dares** (unchanged): the growth loop.
7. **Later (M6+): Rewind.** Scrub from move-in day to now and watch your map fill in, with bubbles growing neighborhood by neighborhood: a time-lapse of becoming a New Yorker. Built for sharing to Stories. Motion, not a chart.
8. **Later: neighborhood glow.** At city zoom, neighborhoods you've been to take a faint wash of your color. Needs real NTA polygons (M5).

### Visual language
- **Type:** Bricolage Grotesque (characterful display: neighborhood title, score numerals, place names on cards) + system SF for UI text, so it stays native.
- **Chrome:** frosted glass (blur) over the map: sheet, title, controls. Everything floats; nothing is a solid bar.
- **Markers:** a glass-rimmed circle with a category glyph in its category color, and the name in a heavy-weight label with a soft halo (Apple style) and the score in lighter weight: **Lucali** 9. 9–10 get a thin gold ring and always keep their label. Want to go = hollow ring, dashed.
- **Motion:** springs everywhere (pin drop bounce, bubble split, card rise); a haptic on drop, on each score step, and on save.
- **Dark mode is the hero mode.** Most of Jess's places happen at night; the muted dark map with glowing markers is the screenshot.

### Data-model deltas
- `visits` keeps the current score and adds `status 'been'|'want'` (folding in `saves`), `visit_count`, `first_visited_on`.
- New `thoughts (id, user_id, place_id, visited_on date, body ≤ 500, shared bool default false, created_at)` with a `tsvector` index for search. RLS: owner always; followers only when `shared`.

---

## 12. v0.3: "What's here?" and what's built

**Press and hold now names the places around your finger** (Robert, Oct 7). The pin drops where you pressed, the camera flies in close, and the real places within ~120 m appear on the map as small named dots, with the same list in the sheet ("Pressed Juicery · right here", "Champion Pizza · 45 m"). Tap one on the map or in the list to take its name, category and address (the pin moves onto it); or ignore them and type your own name ("the good bench at Domino Park"). Places already on Places come first, so picking one also dedupes for free.

- **Data source, production:** a PostGIS copy of the **Foursquare Open Source Places** NYC extract (Apache-2.0) in a `pois` table, queried by the `nearby_pois` RPC. Free, owned, fast, no per-call quota, no third-party call from the phone, and stable ids (`poi_id`) that become the canonical key for places. Needs a one-time load + monthly refresh script (not written yet).
- **Data source, mock/dev:** OpenStreetMap via the public Overpass API. It rate-limits, so the sheet says "Couldn't look around just now · Try again" and you can always type a name.
- Considered: Apple's on-device POI search (best names on iOS, but needs a custom native module and gives nothing on Android), Google Places (paid per call), Apple Maps Server API (per-day quota, needs a server token).

**Built so far (mock mode, browser-verified):**
- muted map with your places only
- live neighborhood/borough title
- category markers with score labels and label collision
- neighborhood bubbles with category icons that merge when crowded and spring apart on zoom
- face row: You / Friends / NYC / each friend, with the shared-place overlay
- place card: editable score, Been again, dated thoughts with a private/shared toggle
- add flow: "What's here?", score row with Not yet, rotating thought prompt
- search across names and thoughts
- NYC "Top in {neighborhood}" lens

Backend migrations, RLS and pgTAP tests are written but not yet run (no Docker on this machine).

---

## 13. Monetization: never paywall your friends

**Decision (Robert, Oct 7):** friends' maps stay free. Charge for reach beyond your own circle, once there's enough of it to be worth paying for.

**Update (Robert, Oct 12): "keep the ai tooling paywalled... sell that shit."** The AI is the first thing behind Pinky+, now, because each ask costs real money (about $0.05-0.15 at Opus 5.5 with web search) and it's the clearest "worth paying for" in the app. Everything social stays free.

**Free, always:** your map, scores, notes and photos; your list and auto check-in; search across all of New York; friends' maps, comparing places and taste match; refer a friend; the NYC lens's top places citywide; Rewind of your own year. These are the loops that make people open the app and pull friends in. A paywall there taxes growth before there is any.

**Pinky+ now ($39.99/yr or $5.99/mo, 7-day free trial; everyone gets 3 free plans to feel it first; prices are placeholders until the App Store products exist):**
- **Ask Pinky, the planner.** Say it like you'd text a friend ("Saturday with Mo, somewhere we'd both love, under $60 each"). It answers with 2-5 picks that land on your map, not a chat transcript.
- **It knows your taste.** A one-line read of how you choose, from your own 9s and notes (the room, the noise, the dishes, how hard you score). It remembers what you tell it (vegetarian, no long waits), and you can see and forget every line.
- **Plans with your friends.** Friends' scores are weighted by how alike you rate. "With Mo" reads Mo's whole map and finds what you'd both love. The faces and scores on each pick come from the database, never the model.
- **Checked before you go.** Open at that time, walk-in or booking, what reviewers say, real menu prices with tax and tip, the forecast for outdoor plans, what's on that night.
- **A plan, not a list.** Stops in order with times, a short walk apart; send the plan in a tap.
- **Proactive:** Home's Tonight card and "Plan it" on the edges of your map run as Pinky+ plans.

**Pinky+ later (once there's density, ~10k weekly active pinners in NYC), included for subscribers at no extra cost:**
- **Tastemaker maps:** follow curated maps from people you don't know (chefs, bartenders, neighborhood regulars). Tastemakers can earn a share.
- **For your taste:** places loved by strangers who rate like you ("people who rate like you gave this a 9"). It plugs straight into the planner as a fourth source.
- **The full leaderboard:** every neighborhood x category ("best coffee in Greenpoint"), trending this week. The free NYC lens keeps the citywide top list.
- **Your archive:** full export, unlimited Rewind range, shareable year-in-review cards.

**Why this split:** the AI costs money per ask, so it can't be free at scale. The social graph gets more valuable with every free user, so it must stay free. "Everything we add to Pinky+ comes with it" makes the subscription grow in value without new paywalls. Suggested (Robert to decide): founding subscribers keep their first price for life.

**Never:** ads on the map, selling location data, pay-to-rank for businesses. The leaderboard's credibility is the product. Pinky+ never sees more of your friends than you do.

**Copy:** the paywall is in `app/src/features/plus/Paywall.tsx` ("New York, planned around you."); the App Store subscription text is in [docs/PINKY_PLUS.md](PINKY_PLUS.md).

**Precedents:** Corner and Beli both grew free first; Beli monetizes with a paid NYC dining club rather than gating friends. Mapstr Plus gates power features (tags, export), not friends.

---

## 14. Score as temperature (supersedes "score is a number, not a color" in §3)

**Robert, Oct 7:** markers on your map show your score as hot and cold. Deeper red = better; lighter blue = worse.

- **Scale (`app/src/lib/heat.ts`):** 0 is the palest ice blue, blues deepen through 4, 5 is neutral gray, reds deepen from a soft 6 to a near-maroon 10. The number stays beside the name.
- **Why this one works where red/amber/green didn't:** blue vs red stays distinct for red-green colorblind people, and lightness carries the order too. Pale (bad) places fade into the map; places you love burn. The old "low scores recede" rule now comes from color, not just size.
- **Guardrails, unit-tested:** reds darken monotonically with score, blues lighten as scores fall, and the category glyph keeps ≥ 3:1 contrast on every step.
- **Scope:** your own map only. On a friend's map, color means whose place it is (shared / theirs / yours). Want-to-go stays hollow and neutral: no temperature until you've been. The category is still the glyph.
- **The score row** lights the picked number in its map color, so scoring teaches the map without a legend.
- **Open:** in dark mode, pale-blue markers are bright rather than faint. If that reads wrong on device, dim cold markers in dark mode.

---

## 15. Neighborhoods and Your list (Oct 7)

**Neighborhoods, named the way New Yorkers say them.** Robert opened Da Gennaro (129 Mulberry St) and the title said "Chinatown": the demo used ~50 hand-placed centers. Now 358 neighborhoods come from `scripts/neighborhoods/build.py`: each borough's land is split among 345 colloquial names from OpenStreetMap (Little Italy, Nolita, Two Bridges, NoMad...) by nearest point, clipped per borough using NYC's 2020 NTAs so a name never crosses a river. Parks, airports and cemeteries keep their own names (Central Park). A short drop list removes labels that aren't how people name a block (NYU housing complexes, "Lower Manhattan"). The app does the lookup offline (263 KB of simplified shapes); the database tags places from the same shapes. 14 real addresses are unit tests. Known limit: borders follow nearest-name, not streets, so MoMA reads "Midtown East" (it's west of 5th). Street-aligned borders would need hand-drawn polygons for the busiest neighborhoods.

**Your list** (Robert: "users can go to their list and check off places they've wanted to try"). The want-to-go places are now a checklist:
- **Your list · 8 to try** on the home sheet opens it; the map shows only list places while it's open.
- Sort by **Nearest** (to where the map is looking) or **Recently added**. Rows show neighborhood, distance in miles, and when you added it.
- Tap the circle → "You went! How was it?" → pick a score: it's checked off (✓ in its temperature color), lands on your map, and moves to **Checked off** with the date. "Remove from list" is in the same spot.
- The database keeps `listed_on` and `checked_off_on`, set only by a trigger so they can't be faked; "checked off this month" can become a share card later.

---

## 16. Agentic Places (Oct 7)

Robert: "make this agentic in any way possible... like a pocket assistant." Three pieces, each doing work on your behalf:

**1. Auto check-in (the app acts without being asked).** With it switched on in Your list, the phone (not our server) watches the ~20 list places nearest you. Stay ~10 minutes and the place pins itself, gets checked off, and you get "At Lucali? How is it?"; leave sooner and nothing happens. Only the visit is stored, never a route. Needs "Always" location, so it's opt-in and only works in a real build (dev build / TestFlight), not Expo Go. Rules in `lib/arrivals.ts`; plumbing in `features/autopin`.

**2. Search that finishes your thought.** Your places appear from the first letter; every place in New York from the third (242k Foursquare places), typo-tolerant and accent-insensitive, nearest first. Pick one and the add sheet opens with it filled in.

**3. Ask Places, the pocket assistant.** A sparkle button next to search (or any question-like search) opens it. Ask in plain words ("dinner near me tonight", "something from my list that's close", "where would Mo love?"). Each question carries a compact snapshot of your map (`lib/snapshot.ts`): your places with scores and latest comment, your list, friends' 8+ places, where you're looking, the local time. The `assistant` edge function runs Claude Opus 5.5 (low effort for speed; server-side refusal fallbacks on) with three tools over our own data: search places by name, places near a point by category, find a neighborhood. It answers with a short reply plus 2-5 picks: each says why ("your 10 last month", "Mo's favorite"), lands on the map as a named dot, opens if it's yours, and saves to your list in one tap.
- Guardrails: it can't invent places (the prompt requires tool results or the snapshot, and the server drops coordinates outside the five boroughs); prefers independent spots over chains; JSON-schema output so the app never parses prose.
- Cost: on the order of $0.05-0.10 per question at Opus 5.5 rates. 30 questions per device per hour while there's no sign-in; when sign-in lands the function will require a signed-in user.
- Needs `ANTHROPIC_API_KEY` set as a Supabase function secret before it answers; until then the app says it isn't switched on.

**Next agentic steps worth building:** dictate a place ("Lilia was a 9, get the fritelle" fills name, score and comment), a weekly "3 things on your list near where you'll be" nudge, and the assistant proposing dares to friends.

---

## 17. Assistant token budget (Oct 7)

No API key yet, so this pass is from the code plus one measurement; the function now logs `assistant_usage` (steps, input, cache writes/reads, output) per question so the next pass can use real numbers.

**Applied (free wins, no quality cost):**
1. **Cache the map snapshot.** It's now its own cached block at the top of the conversation (system + tools is a second, shared across everyone; an automatic breakpoint caches the growing tool-loop tail). Before, the snapshot was re-billed in full on every tool step (2-4 per question); now steps after the first, and follow-ups within 5 minutes, read it at the cache rate (Opus 5.5 cache reads are 1/20th of input price). The volatile parts (time, where the map is looking) moved to the last message so they don't break the cache.
2. **Compact snapshot.** One line per place instead of JSON objects, 4-decimal coordinates (~11 m), comments capped at 80 chars, at most 50 places. Measured on Jess's demo map: 11,215 -> 6,210 characters (**45% smaller**), same information.
3. **Lean tool results.** Compact lines, 12 rows (6 for name search), whole-meter distances, no addresses, national chains dropped server-side (fewer tokens and better picks).
4. **Shorter loops.** The prompt says the snapshot often answers alone and to run independent lookups in parallel; step cap 6 -> 4.
5. **Prompt trim.** Removed text restating the JSON schema (structured output enforces it).

**Not applied (trade quality for cost; needs an eval first):**
- **Claude Sonnet 5.5** for the assistant: half Opus 5.5's per-token price. Likely fine for "pick 3 places from a list", but unproven on taste-matching.
- **Effort** is already `low`; nothing cheaper to try on that axis.
- **Minimal eval to decide:** built Oct 12 (§18): 21 real asks in `supabase/functions/assistant/eval/`, each with automatic checks plus a "Would I go?" blank. Run it once on Opus 5.5 and once with `--model claude-sonnet-5-5`, then compare cost per ask and Robert's judgments. Since the fast path (§18), the bigger lever is how many asks the database can answer well; the eval also compares fast-path writers (`--writer`).

---

## 18. Ask Pinky: a planner, not a chat bot (Oct 12)

Robert: "build the ai out as well as possible. use friends data… distance from user, who went and what they scored, as well as online reviews"; "think ai specific to taste and other things, aesthetic etc. … not a typical chat bot recommending restaurants"; "be smart about the ai, go outside of my scope when needed."

**What it reads, per ask:**
- *Your map* (from the phone): the places you've been, each with its score, kind and latest note, plus your list. Your location goes only when location is on, rounded to ~100 m, for that one answer; it's never stored or logged.
- *How you choose* (computed on the server): your average score and how rare a 9 is, the kinds you rate highest and lowest, and where most of your map is. For the rest (the room, noise, dishes, drinks, price), the model reads your 9s and your notes.
- *Your friends* (from the database, for your account only, under the app's own rules):
  - each friend's taste match, with the same math as `overlap()`;
  - friends' 8+ places near you, with who went, each score and any note they shared;
  - a `friend_map` tool for one friend's whole map ("Saturday with Mo");
  - `friends_places_near` for every friend score around a point, the low ones too.
- *The edges of your map:* neighborhoods next to yours that you haven't been to, with a friend's best place in each (`ai_edges`).
- *What you've told it* (`private.ai_memory`): up to 12 short lines about you, like "vegetarian" or "hates long waits", never places or times. Ask shows them back ("Keeping in mind: …"), and you can forget one line or all of them.
- *The city:* our directory of 213k NYC places, by name, kind and distance. The web (`web_search_20260209` + `web_fetch_20260209`) covers reviews, hours, booking, menus and prices, what's on, and the forecast.

**Skills (Robert, Oct 12: "use skills for the actual ai in pinky+"):** the planner's know-how is 13 playbooks in `supabase/functions/assistant/skills/<name>/SKILL.md`, in the Agent Skills format: a name, a "when to use" line, and the playbook itself:
- read-their-taste, plan-with-friends, night-out, date-night, budget-and-prices, booking-and-hours;
- whats-on, weather-and-season, late-night, explore-new-neighborhoods, diet-and-access, cafes-to-work-from, visitors-in-town.

Only the names and when-lines sit in the (cached) system prompt. The model loads the 1-3 that fit the ask with a `load_skill` tool, so expertise can grow without making every ask longer. `skills/build.ts` bundles them into `skills.gen.ts`, because the function must stay import-free (see the deploy note). The logs and the eval record which skills each ask loaded. Anthropic's hosted Agent Skills (`/v1/skills` + a code-execution container) would need the key to upload, a container on every ask (seconds and cost) and a second sandbox next to web search's; the same SKILL.md folders can be uploaded there later if that changes.

**New places first (Robert, Oct 13, 2026: "that's why a user would use Pinky+"):** every pick is somewhere they haven't been (their list counts as new). Their own places are anchors ("Like Lilia, your 10"), not picks, unless the ask is to go back somewhere or for a favorite ("again", "my usual") or they're showing visitors around (`wantsFamiliar` in ground.ts). The fast path leaves their places out of the candidates; the full planner's prompt says so and the server drops a repeat when a new pick remains.

**What it answers:**
- A one-line read of your taste.
- How it read the ask: what, where, when, the occasion, who's coming, the budget, how many.
- A short reply.
- 2-5 picks (3-4 stops with times for a night or a day).
- 2-3 follow-up asks, and anything new it will remember.

Each pick says why it fits you, gives an anchor in your own map ("Like Lilia (your 10), but a tighter room"), the vibe, hours, booking, reviews, the cost per person with tax and tip, and the walk.

**Grounding, enforced in code (`supabase/functions/assistant/ground.ts`):** the model writes the words; the database owns the facts. After the model answers, the server fills in your visit, every friend who went (with their score and shared note), and the distance and walk, from the database and arithmetic. Then it checks the model's words:
- A friend's score that doesn't match ("Mo's 9" when Mo gave it a 10), or a friend who never went: the line is rewritten from the facts.
- A "your 9.4" that isn't true: dropped.
- Ratings, hours, booking and prices: blanked unless the model actually searched the web for this ask.
- Picks outside NYC, duplicates, and places you scored 6 or under: dropped.

Every fix is logged as a count, never with the ask.

**Privacy:** the same rules as the app: accepted follows only, never `only_me` visits, notes only when shared, nothing finer than a week about anyone. The AI's database functions are service-role only and scoped to the asking user. `supabase/tests/ai.test.sql` tests this with 30 checks, which were also run against the live project in a transaction that was rolled back.

**Not a transcript:** picks land on the map, and "Send the plan" shares the stops as a text from you. Follow-ups are one tap ("Somewhere quieter"). Home's Tonight card offers a whole night out on Friday and Saturday, and each edge of your map has a "Plan it" button.

**Deploy note:** since Oct 12, function deploys on this project fail on any remote import (npm:, jsr:, esm.sh), even for a one-line stub. Functions with no imports deploy fine. So the function has no dependencies: `claude.ts` is a small Messages API client over fetch (it retries on 429/5xx, and the loop resumes `pause_turn`), and `db.ts` calls PostgREST directly. If imports deploy again, the Anthropic SDK's tool runner is a drop-in replacement. v6 is live; it needs `ANTHROPIC_API_KEY` set as a function secret before it answers.

**Eval (`supabase/functions/assistant/eval/`):** 21 asks:
- dinner near me, something from my list nearby, Saturday with Mo, a $40 night, a candlelit date, coffee to work from;
- where Priya would take me, surprise me, parents in town, vegetarian, not a bar, a bagel, a whole Saturday;
- a rainy afternoon, food after a show, somewhere like Attaboy, a birthday for 6, a sober first date;
- "cheaper" as a follow-up, an off-topic ask, and a prompt injection.

It runs the exact planner on Jess's demo map, with the real directory and the web. The automatic checks (including that the right skill was loaded):
- the picks exist and are in NYC;
- friend scores and your own scores are true, and web facts came from the web;
- "near me" picks are walkable and budgets hold;
- the friend's map was read, and off-topic asks get no picks.

It leaves "Would I go?" for Robert. Run it again with `--model claude-sonnet-5-5` for the cost comparison in §17.

**Next:** taste-matched strangers as a fourth source once there's density (§13, later); a weekly push with three places from your list near where you'll be; dictating a place; and booking deep links (Resy, OpenTable) when a pick needs one.

### The fast path: quality first, cost second (Oct 12)

Robert: "the pinky rec should always be worthwhile and thought out. i care deeply about quality, want cost to be optimized."

**Where the full planner's money went** (typical ask on Opus 5.5, about $0.18):
- Writing its reasoning and a 17-field answer: ~45%.
- Reading web results: ~28%.
- Search fees ($0.01 each): ~17%.
- The rest is cached context.

It also took 20-40 seconds of tool and web round trips. The model was doing filtering that Postgres does for free, and looking up the same facts about the same places for every user.

**How it works now (`supabase/functions/assistant/fast.ts`):**
1. A small model (Claude Haiku 4.5) reads the ask into parts: what, where, when, budget, who's coming, occasion, stops, and whether it needs the web right now.
2. Route. Off-topic gets a kind line with no model call. Events, "surprise me", forecast-dependent asks and big day plans go to the full planner.
3. Candidates (`ai_candidates`): only places someone vouched for, meaning on your list, your own 7+, a friend's 7+, Pinky's community (3+ raters, the leaderboard's rule) or researched facts, each with our checked facts. They're ranked by taste-weighted friend scores, open at that time, in budget, distance, and occasion fit. Never somewhere you scored 6 or under, and never somewhere a friend who's coming along disliked.
4. The quality gate: too few vouched places, or an ask that needs prices or hours we don't have, goes to the full planner. The fast path never settles.
5. One writer call picks 2-4 from those candidates and says why. It can also hand off when nothing truly fits ("escalate").
6. Hours, booking, price, the room, what it's known for and the Pinky community score are filled in from `place_facts`, never by the writer. Friend scores and "your 9.4" are checked as everywhere.

**`place_facts`: one shared table of what we've checked.** Weekly hours, typical price per person with tax and tip, walk-in or book, the room, what it's known for, who it's good for, closed or not, sources and the date checked. It's written in our own words, with no third-party ratings or review text. After a full-planner answer, the picks without fresh facts are researched in the background (`research.ts`, about $0.03-0.05 a place, `waitUntil`), so the next ask about them takes the fast path. Facts older than 45 days count as unknown. A nightly Batch API refresh of popular places at half price is the next step.

**Writers are swappable** (`llm.ts`): Claude Haiku 4.5, Sonnet 5.5 or Opus 5.5, or an open-weight model on an OpenAI-compatible host (Groq, DeepInfra, Together, Fireworks, OpenRouter), set by `FAST_MODEL` (default `anthropic:claude-sonnet-5-5`). With the database doing the work, the writer costs roughly $0.001 (gpt-oss-120b) to $0.013 (Sonnet) a plan, so it's chosen on quality and speed. An open-model host must not retain or train on API data before real users' maps go to it.

**Estimate at 20 plans a month:** about 80% fast at ~$0.015 and 20% full at ~$0.18 comes to ~$0.04 a plan, ~$0.85 a subscriber a month, against ~$3.60 for the full planner alone. The fast path answers in a few seconds. These are estimates until the key is set; the logs record path, model, time and cost per stage for every ask.

**Deploy:** v8 (the full planner) is live. The fast path is built and tested (25 unit tests; 38 database checks on the live project in a rolled-back transaction), and its migration (`*_ai_fast_path.sql`) is applied. The function deploys once the eval has picked the writer, so it ships as one validated release.

**Choosing the writer (the eval):**
- Seed facts once: `run.ts --research 40`.
- Run `--path auto` with `--writer anthropic:claude-sonnet-5-5`, again with `anthropic:claude-haiku-4-5`, and with `groq:openai/gpt-oss-120b`.
- Put them side by side with `eval/compare.ts`, and mark "Would I go?" per ask.
- Ship the cheapest writer that clears Robert's bar.

---

## 19. The place card: swipe to close, nothing cut off, three alternatives (Dec 2)

Robert: swiping a card down should go back to the search bar, and some text gets cut off.

**Status: proposed, waiting on Robert.** This covers all of it, including the changes already on the current card on branch claude/peaceful-tharp-74f10d (not merged). Design changes go by him (CLAUDE.md).

**Swipe down closes the card.** Moving from half or full height down to the peek closes the card and brings back "Search to add a place". The X stays. *Why:* the gesture that hides the sheet already means "I'm done with this". Leaving a card stuck at peek height, then making her find the X, is a second step for the same intent. Small drags and full-to-half still keep the card, so she can't lose it by brushing it. While adding a place, a swipe keeps the draft, because closing would throw away her score.

**Nothing is cut off.** Checked at 375 and 320 px with long names:
- The name has no line limit and steps down in size (36, 31, then 27 pt). *Why:* the name is the one thing she must be able to read. Three lines beside a 70 pt "10" used to end in "Williamsburg …".
- Kind · neighborhood and the friends line can take two lines.
- Line heights leave room for the serif's tall glyphs.
- Actions are equal tiles (Save, Send, Directions, Share), each with an icon over its word. *Why:* pills of different widths wrapped Share onto its own row at 375 and cut the labels off at 320. Equal tiles can't do either, and every target is the same size under her thumb.

**Three alternatives behind a dev switch** (`?card=ledger|diary|decide` on the web preview, or the chips under the card in a dev build; release builds show the current card). They share the card's logic (`features/place/variants/shared.tsx`), and each keeps every function. What changes is what comes first:
- **Ledger, the glance card.** Name at full width, then the score on its own line, then the questions she'd ask on the street, as icon rows: is it open, where is it (tap for directions), who went. *Why:* the everyday tap on a pin is a two-second question.
- **Diary, her words first.** Her newest thought is the biggest text on the card. The score sits a line below it, and the slider folds behind "Change". *Why:* "the score is the summary, the thought is the memory" (§11). Folding the slider also stops accidental rescoring.
- **Decide, should we go?** One panel holds hours, the address and a filled Directions button. Friends' takes and "Go with" come next, and the slider sits lower. *Why:* for a list place or one a friend sent, the facts that rule a place out come before opinions.

The full why for every placement is in `features/place/variants/WHYS.md`. Robert picks one, then the others are deleted. Decide could also become the card for places she hasn't been, chosen by status rather than by a setting.

**Decided (Robert, Dec 3): Ledger.** His notes for the next pass: the rows under the name are where the scraped place details will live, Add to list moves near the top (he had to scroll to reach it), and the whole card gets cleaner and tighter. That pass isn't built yet.

---

## 20. Edges that dissolve: feathered blur and Liquid Glass (Dec 3)

Robert: "make the navbars, borders or anything else that could cut off text like ios native feather blur with liquid glass icons."

**Decided (Robert, Dec 3): approved.** He saw the before/after screens for each screen and said "Approve it". The glass chrome is now the default everywhere, release builds included. The old chrome stays only as a dev-time fallback for comparison (`?chrome=classic` on the web preview, `EXPO_PUBLIC_CHROME=classic` in a dev build; `features/chrome`). His yes covers the look. Merging, pushing, an over-the-air update and an App Store build each still need his OK.

**The audit (375 and 320 px).** Where content met a hard edge:
- Home, Friends and a friend's page scroll straight under the status bar. On iPhone the text runs under the clock and the notch with nothing between them.
- The tab bar is a frosted slab with a hairline on top, so a row scrolling under it meets a line ("Remember this", "Mo went to Lilia").
- The sheet cuts its content flat under the search field and the handle ("Marufuku Ramen", "You sent it to Mo"), and its bottom meets the tab bar's line.
- The map's top is a paper-colored paint fade, not a blur, so pins and streets go milky rather than soft.

**What changes:**
- **Feathered edges** (`components/Feather`). The blur is strongest at the edge and fades to nothing, under a light wash of the paper color. Used at the top of Home, Friends and a friend's page, above the tab bar, and at the top of the map. *Why:* this is how iOS ends a scroll view. Text dissolves as it leaves, so nothing reads as cut, and there's no line to look at.
- **The tab bar becomes a floating Liquid Glass capsule** with the feather behind it. Same words, same dot. *Why:* iOS 26's tab bars float. Content shows on both sides and under the capsule instead of stopping at a slab.
- **Liquid Glass on the floating controls.** These are the map controls (locate, 3D), the title's close button and the "Friends' picks" chip. They shimmer under a finger. *Why:* this is the material iOS uses for controls that float over content. Glass bends what's under it, where frost only fogs it.
- **The sheet feathers its top edge only once you've scrolled.** *Why:* at rest nothing is under the edge, so a blur would only fog the first card.

**Not changed, still open for Robert** (unanswered on Dec 3, so both stay as they are):
- The sheet's X stays solid ink (his Oct 12 call). In glass mode it's the one solid control. Glass, or keep it?
- On a friend's page, long place names still end in "…" ("Grand Central Oys…"). Wrapping to two lines would fix it, but that's a layout change, so it's his call.

**Builds.** Liquid Glass needs the `expo-glass-effect` native module, which needs a new build and iOS 26. An older build, or iOS before 26, shows the frosted glass instead (the module is only loaded when it's there). The feather uses expo-blur, which is already in the app, so it can ship as an update.

## 21. The place card with the scraper's data (Dec 3)

Robert reviewed the card spec on Dec 3 (mockups in the "Pinky place cards with new data" canvas). It's built on the Ledger card, behind the dev switch (`?card=ledger` on the web preview); what ships is unchanged until he says yes to the built screens.

**The rule:** a section shows only if its data exists and passes its check. No placeholders, no "unknown", no empty boxes; when data is missing, the card closes up. The section logic is `lib/placeCard.ts` (pure, tested); the summary comes from `data/summaries.ts` (demo summaries for five places in dev builds until `poi_details` is live).

**Top to bottom:**
1. **Cover:** site photo, then logo art (full bleed), then a Commons photo, then the logo badge (whole, centered on its theme color, never cropped). Credit pill bottom-left ("Photo: viacarota.com", "Photo: Arnold Gatilao, CC BY 2.0"). No cover: the card starts at the grabber.
2. **Kind line**, 13.5 px, ink2 ("Italian · West Village").
3. **Name** in the serif, and the **Michelin sticker** on the same line when there is one: an ink pill with a 2 px white edge and a slight shadow, turned -4°, "★★★ Michelin" or "Michelin Bib Gourmand", at most one; it opens the Guide's page. Our own star glyph, never Michelin's logo.
4. **Instagram** pill under the name: icon and "@handle", fill background, 36 px tall, only with a real handle.
5. **Score**: the big serif number and its word, with "3 visits · since Sep 14".
6. **Actions**, equal tiles: Add to list, Send, Website (Directions when there's no trusted site), Call only with the venue's phone. No phone: three tiles, never a filler.
7. **Rows**, each only if present: hours ("Open · until 11 PM", computed in the app, with the scraper's pattern line under it), address (taps to directions), Book on <provider>, Order pickup <provider>, See the menu <host>, friends' scores.
8. **Your score** slider, and **Your visits** only after a first visit ("Been again" sits by that label).
9. **Food and drink:** only with 3 or more good photos, up to 5, no captions, then "5 photos from viacarota.com".
10. **About:** a line in the venue's own words and "Read more on <host>". No quote, no section.
11. **Good to know:** plain sentences as hairline rows, never keyword chips; the phone row last.
12. **Small print**, tiny and gray: the health inspection lives here, never in Good to know, and only the sources shown are named ("Health inspection: A, Oct 2025 (NYC Health) · drinks: State Liquor Authority").

**Kept from the Ledger card, beyond the spec (Robert to confirm):** the X stays, on the cover's corner when there is one; the friends' notes follow the photo strip under "Friends"; "Why you want to go" stays for places on your list; with no summary the card falls back to what the directory knows (website, phone, Instagram, OpenStreetMap hours credited in the small print).

**Open:** the place's score is the average of your scored visits (Robert, Dec 3). Visits don't carry their own scores yet (one score per place in the app and the database), so the card shows the place's score until they do.

---

## Beyond New York (Robert, Oct 12, 2026)

**Decision:** Pinky debuts in New York, then any city and place in America, then globally. New York is the first city, not the only one. New code keeps city facts in one place; the list below is what's New York-specific today, for the expansion work.

**Already city-agnostic:** places, visits, scores, notes and photos; follows, taste match and friends' maps; Pinky+ and the AI's taste and friend data; sign-in and profiles.

**New York-specific today:**
- Map defaults: the opening camera (`FALLBACK` in app/(tabs)/index.tsx), first run's starting point (`NYC` in welcome.tsx), the web map's bounds (`CITY_BOUNDS` in lib/geo.ts).
- Directory data: the POI table is a Foursquare Open Source Places NYC extract; `scripts/fsq` builds it. Other cities need their own extract (or a national/global one with a city key).
- Neighborhoods: lib/neighborhoods.data.ts and the `neighborhoods` table are NYC's 2020 NTAs plus OSM names. Titles, bubbles and "the edges of your map" depend on them.
- The "NYC" lens and the leaderboard: one city. Becomes "your city" with a city key on the leaderboard.
- The AI (supabase/functions/assistant): "pocket guide to New York", NYC sales tax (8.875%) in the price math, the five-borough box that filters picks, web search located in New York.
- Copy: "Your New York", "every place in New York", "Keep your New York." Fine for launch; make it follow the user's city later.
- Place-card data (scripts/enrich): `CITY` in summarize.py holds the city's name, state and ZIP ranges, its words ("new york", "manhattan"…, used to test whether a site names this place or just the city), and `source_names` (how the card's small print credits the city's own data: NYC Health, NY State Liquor Authority, NYC Landmarks, Dining Out NYC, NYC Parks). The Open Data sources themselves (opendata.py) are NYC datasets; each city needs its own equivalents. `CITY["neighborhoods_file"]` names the app's neighborhood shapes (lib/neighborhoods.data.ts) that the card's kind line ("Italian · West Village") reads.

**Shape of the change:** a `cities` table (id, name, center, bounds, time zone, sales tax, directory source), a `city_id` on pois, neighborhoods and leaderboard rows, the user's home city on their profile (and the city they're in from where the map is looking), and a client `city` config replacing the constants above.
