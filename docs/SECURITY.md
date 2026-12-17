# Pinky: threat model and findings

Pinky is a location product with a social graph. The worst failure is one person learning where
another person goes, or when. Findings are ranked by harm to a person, then likelihood, then
cost to fix. Described by effect only: no exploit steps here or on the dev board. System map
and the full privacy matrix: [ARCHITECTURE.md](ARCHITECTURE.md).

Severity: **Critical** a stranger or a blocked person sees your data, exact times or places, or
an account is taken over. **High** friends see more than the rules allow, a secret is exposed,
or deletion is incomplete. **Medium** abuse at scale, cost blowups, data loss on sync. **Low**
hygiene.

## Threat model

| Who | Wants | Main defenses |
|---|---|---|
| **Stalker friend** (an accepted follower) | Where and when you go, in more detail than you share | Week-only dates for other people (S-06), Just me hides a place and everything on it, no location trail or live location stored, notes private unless shared |
| **Ex who was blocked** | Keep watching after the block | Block ends follows both ways and stops new ones; `can_see` checks blocks; profiles hidden both ways; dares cleared (S-02); photo access tied to the note's author (S-04); links already issued last up to a day (S-09) |
| **Scraper** | The user directory, photos, the POI data | Nothing for anonymous callers; signed-in users can still list all profiles and avatars (S-08); POI directory is public by design |
| **Malicious follower** | Plant content or steer you: dares, notes the AI reads, fake follows | Dares only between connected people (S-02); follow rows can't be rewritten (S-05); notes are data to the AI (S-10, open) |
| **Compromised client with the publishable key** | Anything the API allows beyond what the app shows | Every rule is in the database (row rules, column grants, definer functions with `auth.uid()`); `private` schema not exposed; service-only functions revoked from users; the service key is only in function secrets |
| **Prompt injection** (a friend's note, a web page during research) | Make Pinky recommend, remember or say something | Structured output schemas, length caps, claim checks against the database (`ground.ts`), facts the app shows come from the database; no "data, not instructions" rule yet and shared research is reused by everyone (S-10) |

## Findings register

S-09 to S-14 and S-16 were merged into `claude/live-backend` on Dec 16 (still not live; the rows below say *branch* until they are).

Status: **fixed (live)** = applied to the live project and re-tested there; **fixed (branch)** = on a branch, tested (inside rolled-back transactions on live where it touches the database), not live; **proposed** = written up, waiting on Robert's product call; **open** = not started.

| ID | Sev | Effect on a person | Evidence | Fix | Status |
|---|---|---|---|---|---|
| S-01 | Critical | Anyone signed in could see who first pinned a place and the exact second, for every place they can see, including people they've never met and people who blocked them | Rolled-back probe as @bentest: 22 places with a non-friend creator, 23 with exact `created_at`; `places_read` exposes all columns (`20261007000005`) | Column grants: `created_by`, `created_at` leave the API (`20261019000033`) | fixed (live Oct 19) |
| S-02 | Critical | A stranger, or someone you blocked, could dare you to a place; when you then scored it, even as Just me, the dare showed them the exact time and your score | Probe: blocked @camtest inserted a dare to @bentest; after a Just me score the dare showed `completed`, the score and an exact time (`dares_insert`, `visits_after_write`) | Dares only between people with an accepted follow either way and no block; a Just me visit completes nothing; completion stamped with the week; times leave the API; a block deletes dares between the two (`033`) | fixed (live Oct 19) |
| S-04 | Critical | Anyone who had once seen a photo's path (an ex before a block, a friend before you made the place Just me or unshared the note) could regain access to that photo for good | Probe: @bentest, not a follower of @camtest, gained read access to Cam's photo object after writing a note of his own that referenced it (`photo_visible`, `20261013000032`) | A note's photo must be in its author's folder (check constraint), `photo_visible` checks the folder, notes are written through `save_thought` which checks it too (`033`) | fixed (live Oct 19) |
| S-03 | High | Followers could see your Just me places and scores in the activity feed | Probe: after Ana's place went Just me her visit was hidden but her activity row with the score stayed readable (`activity_read`) | `activity_read` also requires the place not be Just me (`033`) | fixed (live Oct 19) |
| S-05 | High | The person you follow could edit the follow row: put anyone on their follower list without consent, including across a block, which the AI's friend functions then trust | Probe: @anatest rewrote a follow row to name @camtest as her follower (`follows_accept` allows any column) | Only `status` is updatable (`033`) | fixed (live Oct 19) |
| S-06 | High | Friends received your exact dates and times (the day you first went, the second you last changed a place, when you wrote a note) though the app only shows the week | Probe: as @bentest, Ana's `updated_at` and `created_at` came back to the second; `sync.ts` selects `first_visited_on`, `updated_at`, `visited_on`, `created_at` for friends | `sync_visits` / `sync_thoughts` give others the Monday of the week and you your own exact dates; notes saved through `save_thought` (`033`); exact columns revoked from the API (`034`, needs the new build first); app reads and writes through them | half live: 033 live Oct 19; 034 waits for the new build |
| S-07 | Low | The AI's friend functions check accepted follows but not blocks; safe today only because a block deletes follows and S-05 stops rewrites | Code: `ai_friends`, `ai_friend_places`, `ai_friend_map`, `ai_enrich`, `ai_candidates`, `ai_edges` join `follows` directly | Use `private.can_see` (or add `blocked_between`) in each | open |
| S-08 | Medium | Anyone who signs up can download the whole user directory (handle, name, move-in month, avatar), and every profile picture, including from people who blocked them | `profiles_read` is "anyone signed in, not blocked" and takes any filter; `avatars_read_signed_in` allows every signed-in user to read and list every avatar | People search as an RPC (3+ characters, 10 results, rate-limited); profiles readable directly only for self and follow edges; avatar reads follow profile visibility | proposed, needs Robert: [ADR 001](adr/001-people-directory.md) |
| S-09 | Medium | A 7-day photo link keeps working for up to a week after a block, unshare or Just me for whoever holds it. Separately, the app never re-signs links it stored, so friends' photos stop loading a week after they were first seen | `PHOTO_LINK_SECONDS = 7 days`; `sync.ts` keeps any photo already in state; state is persisted | Links last a day and are re-signed once under half their life, tracked per path; only a copy on the phone is kept across refreshes (`lib/links.ts`, `sync.ts`, tested in `lib/live.test.ts`). Residual: the server can't cap how long a client signs for, so a modified app could still sign longer links for photos it can see now | fixed (branch) |
| S-10 | Medium | A friend's shared note or a web page read during research could steer Pinky's picks, or plant a line in your AI memory; research lands in `place_facts`, which every user's fast path reuses | Code: notes and facts enter prompts as quoted text with no "data, not instructions" rule (`planner.ts`, `fast.ts`); `remember` lines aren't checked against what the person said | "Data, not instructions" rule in `SYSTEM` (planner.ts), `WRITER_SYSTEM` (fast.ts) and research's prompt; `remember` lines kept only when they're the person's own words (`ownWords`, ground.ts, both paths); research output checked field by field before saving (`sanitizeFacts`, research.ts: links, emails and steering text out, hours, price, booking and sources validated). Deno: 31 tests pass, `deno check` clean. No migration: only the function writes facts and memory, and both tables are empty on live. Not deployed (needs Robert's OK). Residual: a rule lowers the odds, it doesn't make injection impossible; picks are still grounded against the database | fixed (branch) |
| S-11 | Medium | Cost blowup: anyone can make throwaway accounts and start a 7-day unlimited trial directly, even with Pinky+ hidden in the build, at 30 requests an hour each; nothing caps total spend | `plus_start_trial` granted to every signed-in user; `assistant_allow` is per user only | `private.config` (`036`): `trial_open` is off, so `plus_start_trial` refuses and `plus_status` offers no trial; `assistant_allow` also stops at `assistant_daily_cap` requests across everyone per 24 hours (300 to start). `cost.test.sql` 10/10 on live, rolled back; a probe showed a fresh account starting a trial before. Still Robert's: a spend limit on the Anthropic workspace, and the real cap once prices are known. Billing (`20261216000078`) then drops `plus_start_trial` altogether: the trial is Apple's intro offer, so `trial_open` stays off | fixed (branch) |
| S-12 | Medium | Anyone can lock the App Review account out (10 failed tries an hour across everyone); guessing the code is not realistic (~5 years at the limit) | `review_login_check` counts failures globally, for any email | Other addresses get a plain no and aren't counted; failures count per review email (`037`). `review_login.test.sql` 6/6 on live, rolled back; a probe showed the lockout before. Residual: whoever knows the review email can still lock it for an hour, so it should be unguessable (Robert: today's is easy to guess) | fixed (branch) |
| S-13 | Medium | Once someone can see more than the API's row cap (Supabase default 1,000; check Settings → API), friends' places silently go missing from their map. At 50 friends × 300 places a refresh is ~15k visit rows, ~8k notes, ~6k places: about 8 MB raw (~2 MB compressed), ~14 refreshes a day, ~0.75 GB a month per heavy user, so the plan's included egress covers about 300 such people | `sync.ts` full read on every refresh; no paging; estimate from row sizes | Now: visits and notes read in keyset pages of 500 (`sync_visits_page` / `sync_thoughts_page`, `035`; no page over 1,000), follows in pages, profiles and `places_info` in chunks (`lib/paging.ts`). Keep the API's max rows at 500 or more. `paging.test.sql` 12/12 on live, rolled back. Later: delta sync (a server change counter, not timestamps, so it never reveals times) when monthly egress passes ~100 GB or median friends passes ~10 | fixed (branch) |
| S-14 | Medium | One photo the server refuses blocks the outbox for good, and while anything is queued the map never syncs again | `remote.ts`: any upload error is a `Retry`; `refresh()` returns early while `pending() > 0` | A refused photo (4xx) is final: the words save, the photo is dropped; server errors count as tries and a change is dropped after 8 tries spread over at least a day (network trouble never counts); rules in `lib/outbox.ts`, tested in `lib/live.test.ts` | fixed (branch) |
| S-15 | Medium | The city ranking counts Just me scores; a neighborhood list needs only 3 raters, so two colluding accounts can estimate a third person's score at a quiet place | `leaderboard_city` reads every scored visit; `leaderboard()` 3+ per neighborhood | Decide whether Just me counts (it shouldn't if Just me means just me); raise the neighborhood minimum to 5 | proposed, needs Robert: [ADR 002](adr/002-just-me-and-rankings.md) |
| S-16 | Low | A change the server rejects for good is dropped without telling the person | `remote.ts flush()` drops non-retry errors with a dev-only warning | One "didn't save" alert per flush that lost a change or a photo | fixed (branch) |
| S-17 | Low | Slower queries at scale | Performance advisor: 21 policies re-evaluate `auth.uid()` per row; 9 unindexed foreign keys | New policies use `(select auth.uid())`; rewrite the rest with the next policy change; index `thoughts(place_id)`, `places(created_by)` | partly fixed (branch) |
| S-18 | Low | None reachable through the API; TRUNCATE ignores row rules | `anon`/`authenticated` held TRUNCATE, TRIGGER, REFERENCES on public tables | Revoked (`033`) | fixed (live Oct 19) |
| S-19 | Low (unverified) | Photo metadata (GPS, time) reaching friends | Photos are re-encoded by the image manipulator before upload (`pickPhoto.ts`), which writes a new JPEG without the original metadata; not checked on a device | Download one uploaded test photo and check it for EXIF | open |
| S-20 | Low | Removing a place leaves its photos in your folder until you delete your account; the assistant's rate-limit ledger keeps your id and request times for a day after deletion | `remote.ts remove` deletes rows only; `private.assistant_calls` has no foreign key | Delete photos with the place; delete ledger rows in `delete_user_data` | open |
| S-21 | Low | Repo and live project history differ (no effect today) | Live has two search migrations (`search_fuzzy_short_queries`, `search_min_three_letters`) with no file of their own; the live `search_pois` matches the repo's latest (`place_kinds` redefines it after both) | Note it in the migrations folder; apply future migrations only from files | open |

### Checked and fine (Oct 19)

- **Anonymous access:** nothing from any table or bucket; only `search_pois` and `nearby_pois`
  (directory, and known places only for a signed-in caller). Probed as `anon` and over HTTP.
- **Pending and rejected followers:** a pending follower sees the profile only (probe: 0 visits,
  0 notes, 0 activity rows). Rejected requests are deleted.
- **Security-definer functions:** all 37 set `search_path`; none callable by `anon` except the
  two directory searches; every user-facing one reads `auth.uid()`; service-only ones (`ai_*`,
  `plus_take`, `delete_user_data`, `review_login_check`, …) are revoked from users. `private`
  isn't exposed by the API (HTTP 406).
- **SSRF:** the assistant only calls fixed hosts (Anthropic, this project, configured model
  hosts). Web search and fetch run on Anthropic's side.
- **Account deletion** (`functions/account`): removes both storage folders, score history,
  dares, places only you had, then the auth user, which cascades to profile, visits, notes,
  follows, blocks, push tokens, Pinky+ and AI memory. Re-signing up starts clean. Gap: S-20.
- **Review sign-in brute force:** 10 failures an hour; a 6-digit code would take years. Gap: S-12.
- **Outbox:** in order, one at a time; pins, notes (by phone-made id), shares and removals are
  idempotent, so retries are safe. Gaps: S-14, S-16.

## Rolling out the branch fixes

1. ~~Apply `20261019000033_privacy_fixes`~~ Applied Oct 19 with Robert's OK. Afterwards: the 27 checks that don't depend on 034 passed on live, the original probes on @anatest/@bentest/@camtest all came back closed, and every call the current build makes still worked.
2. Apply `20261216000075_sync_paging` (new functions only), `20261216000076_cost_guards`
   (trial closed, daily AI cap; the current build hides Pinky+) and
   `20261216000077_review_login_per_email`. All three are safe for builds already out. The
   next build reads through them, so it must be live first. They were written Oct 19 as
   `035`–`037` and renumbered Dec 16 to sort after the trunk's newest (`074`); none of
   `040`–`074` touch what they change, so they apply cleanly on top. Live records its own
   version stamps (S-21), so apply them by file through the MCP tool, in order. Checked Dec 16:
   none of the three is on live yet.
3. Ship the app build with the new `sync.ts` / `remote.ts`.
4. ~~Apply `20261019000034_hide_exact_times`~~ Applied Oct 21 (live builds read through
   `sync_visits` / `sync_thoughts`, which stay).

`supabase/tests/privacy.test.sql` (30 checks) passed against the live project with both
migrations applied inside a transaction that was rolled back (Oct 19); each check's failure
before the fix was shown by the probes cited above.
