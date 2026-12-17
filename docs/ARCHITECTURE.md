# Pinky: architecture and privacy map

What runs where, who is trusted, and exactly what each kind of person can see. Kept short and
true: when a migration, RPC or edge function changes what crosses a boundary, update this file
and [SECURITY.md](SECURITY.md) in the same change. Last checked against the live project
(`trtxtjilbucfbscdftej`) on Oct 19, 2026, at migration `privacy_fixes` (033, live). Marks of
**(branch)** now mean only migration 034 and the new sync in the app, not yet live.

## Components and trust boundaries

```
 iPhone app (Expo)            ── untrusted: anyone can call the API with the publishable key
   store.ts ← sync.ts (reads)       and their own access token, from any client
   outbox remote.ts (writes)
        │  HTTPS, publishable key + user JWT
 ═══════╪═══════════════════════════  boundary 1: the public API
        ▼
 Supabase Auth (email code, Sign in with Apple)
 PostgREST (schemas public, graphql_public; `private` is not exposed)
        │  runs as role `authenticated` (or `anon` without a session)
 ═══════╪═══════════════════════════  boundary 2: row rules and grants
        ▼
 Postgres + PostGIS
   public tables, each with RLS; helpers in `private` (security definer, search_path set)
   private tables: plus, ai_memory, assistant_calls, reports, review_login, review_attempts
 Storage: photos/<uid>/…, avatars/<uid>/… (private buckets, policies by folder), map (public glyphs)
        ▲
 ═══════╪═══════════════════════════  boundary 3: service role (bypasses RLS)
        │
 Edge functions (Deno, import-free), service key in function secrets only
   assistant   checks the user's JWT, then calls ai_* with p_user = that user
   account     checks the user's JWT, deletes their storage, rows, auth user
   review-login  no JWT; checks one fixed review account's code hash
   plus-billing  RevenueCat's webhook (shared Authorization secret) or the user's JWT ("sync
                 me"); either way re-reads RevenueCat with the secret key and sets only
                 private.plus.active_until (plus_set_from_store, service role only)
        │
 ═══════╪═══════════════════════════  boundary 4: third parties
        ▼
 Anthropic API (the planner; web_search / web_fetch run on Anthropic's side)
 Apple (Sign in with Apple token revoke on deletion)
RevenueCat (App Store subscriptions; the app has the public appl_ key, the function the secret)
```

Rules that hold across the boundaries:

- The app only ever has the publishable key. The service key lives in function secrets.
- Everything another person sees is decided at boundary 2 (row rules, column grants, or a
  security-definer function with an explicit rule). The app's display (week labels, hiding)
  is never the control.
- Edge functions act for exactly one person: the JWT's user. Service-only functions take
  `p_user` and are revoked from `anon` and `authenticated`.
- Text from users or the web (notes, `place_facts`, research pages) is data for the model,
  never instructions (SECURITY.md S-10 tracks where that isn't enforced yet).

## Data flows that carry another person's information

| Flow | Path | What crosses |
|---|---|---|
| Map sync | `sync.ts` → `follows` (paged), `profiles` and `places_info` (chunked), `sync_visits_page` / `sync_thoughts_page` (keyset pages of 500, S-13) **(trunk, migration `075` not live yet; live builds read `sync_visits` / `sync_thoughts`)**, Storage signed links | Friends' visits, scores, shared notes, photo links; kept on the phone in SQLite |
| People search | `session.ts search()` → `profiles` ilike | Handle, name, color, avatar path of anyone signed in and not blocked |
| Avatars | `signAvatars` → `avatars` bucket, 1-day signed links, re-signed at half life | Profile pictures |
| Taste match | `overlap(other)` (invoker, RLS) | A number from both maps |
| Leaderboard | `leaderboard()` over `leaderboard_city` (refreshed every 10 min) | Aggregates, no user ids, 3+ raters per neighborhood list, 5+ citywide |
| Activity | `activity` table (no app reader yet) | Week, place, score of people you can see |
| Dares | `dares` table (no app UI yet) | Sender, recipient, place, message, status, score |
| What's here | `nearby_pois` | Places near the press point that you're allowed to see |
| The assistant | `ai_friends`, `ai_friend_places`, `ai_friend_map`, `ai_enrich`, `ai_candidates`, `ai_edges` → prompt → Anthropic | Friends' display names, scores, shared notes (140 chars), place coordinates; no dates |
| Shared research | `place_facts` (one row per place, every user's fast path reads it) | Web-derived hours, prices, room, "known for" |
| Reports | `report_user` → `private.reports` | Reporter, reported handle, reason, detail (Robert reads) |
| Push | `push_tokens` only; nothing sends pushes yet | None today. Any future push payload must pass the same rules |

## Privacy matrix

Who can see what. "RLS" means the row rule on that table; `can_see(v, o)` is "v is o, or v
follows o (accepted) and neither has blocked the other". After branch fixes unless marked.

| | Self | Accepted follower | Pending follower | Blocked (either way) | Stranger (signed in) | AI acting for self | AI acting for a friend | City aggregates |
|---|---|---|---|---|---|---|---|---|
| **Profile** | All of it (`profiles_update` own) | Handle, name, color, avatar | Same as stranger | Nothing: `profiles_read` hides both ways; blocker sees `my_blocks()`. Avatar files stay readable (S-08) | Handle, name, color, avatar, move-in month (`profiles_read`: anyone signed in, S-08) | Own | Display name (`ai_friends`, accepted follows) | None |
| **Place / visit** | All (`visits_read`) | Visits minus Just me (`visits_read`, `can_see`) | None (`can_see` needs accepted) | None (`can_see` block check) | None. The place row only if it's a directory place, someone they can see went, or 3+ people went (`place_visible`); never who created it or when (S-01, branch) | All own (the phone's snapshot) | Accepted follows, never Just me (`ai_*`; no explicit block check, S-07) | Place rank if 3+ eligible raters |
| **Score** | Yes | Yes, unless Just me | No | No | No | Yes | Yes, same rules | In `rank_score`, no ids; includes Just me (S-15) |
| **Note** | All | Shared notes on non-Just-me places (`thoughts_read`, `place_hidden`) | No | No | No | Own latest note per place (snapshot) | Latest shared note, 140 chars (`shared_note`) | None |
| **Photo** | Own folder | Photo on a note they can read (`photo_visible`, author's folder only, branch S-04); 1-day signed link | No | No, except links already issued, up to a day (S-09) | No | Not sent | Not sent | None |
| **Dates** | Exact | Week only (`sync_visits` / `sync_thoughts`; exact columns revoked by migration 034, branch S-06). Live today: exact | None | None | None | Own (snapshot) | None (no dates returned) | None |
| **Just me places** | Yes | Nothing: visit, note, photo, feed row, dare completion all hidden (S-03, S-02 branch) | Nothing | Nothing | Nothing | Yes | Never (`not only_me`) | Counted in the leaderboard (S-15) |
| **List (want) places** | Yes, with dates | Visible (status want, no score), unless Just me; week of saving only (branch) | No | No | No | Yes | Not used (friend functions read scored visits) | Not counted (no score) |
| **Dares** | Sender and recipient (`dares_read`) | Can send to someone they follow or who follows them (`dares_insert`, branch S-02) | Can't send (no accepted edge) | Can't send; existing dares deleted on block (branch) | Can't send (branch; live: can) | Not used | Not used | None |
| **Activity** | Own | Rows of people they can see, minus Just me (`activity_read`, branch S-03), week only | No | No | No | Not used | Not used | None |
| **Push tokens** | Own (`push_tokens_own`) | No | No | No | No | No | No | None |
| **AI memory** | Own: `my_ai_memory`, `forget_ai_memory` | No | No | No | No | Read and add (service role, `p_user`) | Never | None |

Anonymous (no session): nothing from any table or bucket except the public POI directory
through `search_pois` and `nearby_pois` (checked live over HTTP and as `anon`, Oct 19).

## Sync and scale

`sync.ts` reads everything you can see on sign-in, on every return to the app, and every 3
minutes while open; the outbox (`remote.ts`) sends writes in order, one at a time, and sync
waits while anything is queued. Numbers, the row cap and when to move to delta sync are in
SECURITY.md S-13.
