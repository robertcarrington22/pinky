# 001. Who can look up whom (S-08): proposal, waiting on Robert

Status: **proposed** (Oct 19, 2026). Nothing is built. It changes how finding people works, so it needs Robert's yes.

## What could happen to a person

Anyone who makes an account can download the whole user list: every handle, name, move-in month and profile picture, including from people who blocked them. A list of young New Yorkers, with faces and when they moved here, is what a scraper or a stalker wants first. Places, scores and notes are not exposed by this; only who's on Pinky and what they look like.

## Why it happens

- `profiles_read` lets any signed-in person read any profile that hasn't blocked them, with any filter, so a few requests page through everyone.
- `avatars_read_signed_in` lets any signed-in person read every file in the `avatars` bucket.
- People search runs in the app as a raw `profiles` query (`session.ts search`: `ilike`, 2+ letters, 20 rows).

## Options

1. **Leave it.** Simple, but the directory is one script away.
2. **Search through the server, profiles only for people you're connected to (recommended).**
   - `search_people(q)`: 3+ characters, at most 10 results, an exact handle first, 30 searches an hour per person, never people who blocked you or whom you blocked.
   - Reading `profiles` directly: only yourself and people with a follow row with you (either way, any status, so requests still show).
   - Avatars: readable only when the profile is (same rule, in the storage policy).
   - `handle_available(handle)` instead of reading profiles to check a handle.
   - Invite links (`claude/ux-flow`) show the inviter through the invite function, not a profile read.
3. **Make people opt in to being found** (a "Findable by name" switch). Most private, but friends who can't find each other is a real cost for a new app.

## What changes for people (option 2)

- Search needs 3 letters, not 2, and shows up to 10 people.
- A stranger's profile and picture show only in search results and once you're connected; nobody can page through everyone.
- Nothing changes for friends, requests, the map or the feed.

## Cost and timing

One migration, one pgTAP test, small changes in `session.ts` (`search`, `handleTaken`) and wherever the UX branch reads a stranger's profile. Cheapest before launch: after launch, older builds that read `profiles` directly would break, so it would need the two-step rollout used for S-06.

## Recommendation

Option 2, before the first public release.
