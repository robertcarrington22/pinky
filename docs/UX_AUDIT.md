# User flow audit (Oct 19, 2026)

Branch `claude/ux-flow`, from `claude/live-backend` at ea720c2. Walked in the web preview (demo data, 375x812) and in the code for the live-only parts (sign-in, follow requests). Three people:

- **(a) Day 1:** just installed, no friends, no places.
- **(b) Month 3:** 40 places, 4 friends, Friday 6pm, picking dinner.
- **(c) Invited:** got "Join me on Pinky so we can compare places. I'm @jess." and wants Jess's map now.

## Taps to the goal

| Person | Goal | Today |
|---|---|---|
| (a) Day 1 | First place on the map | 7 taps: Get started, location, type, tap, slide, Next, Skip. Good. Skip the places step and Home is one button and nothing else. |
| (b) Month 3 | A friend-loved place for dinner tonight | 1 tap if it's already on your list (Home's To try row, nearest first). Otherwise 3 or more (Friends, a friend, their loves list), one friend at a time, sorted by score, not distance. Nothing shows "friends loved it, I haven't been, near me". |
| (c) Invited | See the inviter's map | About 18 taps plus two waits. The invite has no link: find the app in the store, install, sign in (email + code), name/handle/color/month, four first-run screens, then Friends, type the handle, Follow, **wait for Jess to approve**, open Jess, See her map. Jess has to follow back and **you** approve before she sees yours. Meanwhile Home is empty. |

## Friction list

Ranked by how often it happens × how much it hurts.

1. **The invited friend can't get to the map they were invited to.** No link in the invite, follow needs approval both ways, and nothing in first run knows who invited you. Every new user who arrives by invite hits this, and it's the moment the app has to prove itself. *(Belong)*
2. **Home hides friends until you add a place.** With 0 places, Home shows only "Add places you love", even when your friends have 90 visits. No feed, no To try, no invite. Every Day 1 and every invited user sees this. *(Belong, Decide)*
3. **"See Mo's map" did nothing when the map was already open.** `router.navigate('/')` from a friend's page pushed a second set of tabs with a fresh map that never got the request; the user lands on their own map. It also stacked a duplicate tab bar under the swipe-back. **Fixed** (`openOnMap` goes back down to the tabs first). *(Belong)*
4. **Removing a place from your list is instant, silent and deletes your notes.** The "On your list" pill on the card and the bookmark on a friend's page call `removePlace`, which also deletes your notes and photos for it. No confirm, no undo. *(Remember)*
5. **The place card doesn't show what friends said.** It shows "Priya 10" but not her shared note or photo; Home's diary shows them, inline, in a different layout. Tapping a friend on the card does nothing. *(Decide)*
6. **No way to say "I've been there" from a friend's list.** For a new or invited user, "You haven't been anywhere Mo has. Yet." is usually false: they just haven't scored those places. Scoring one means row → map → card → slide, then back to the friend page. *(Remember, Belong)*
7. **Five names for one thing.** Save, Save for later, Add to your list, On your list, To try, Your list, plus a bare bookmark. In the add flow, with no score, two buttons do the same thing under different names ("Add to your list" and "Save for later"). *(Remember)*
8. **Friday 6pm has no good answer on the map.** The Friends and NYC lenses lost their buttons on Oct 8 (FaceRow is no longer rendered), so "friends loved it, I haven't been" exists in code (FriendsPanel) but can't be reached. The To try row only covers your own list. *(Decide)*
9. **Stale copy.** "Press and hold anywhere on the map, or Drop a pin" (the button is gone), "drop a pin where it is", "Dare them somewhere new" (no dares in the UI), "match after 3 shared". *(all)*
10. **Two "Lately" feeds.** Home's has quotes, photos and a save button; the Friends tab's is plainer, with no save button. Same data, two behaviors. *(Belong)*
11. **"0 places in common" on every friend row** for a new user reads as a dead end. "26 places" is the interesting number until you overlap. *(Belong)*
12. **Checking off a list place has no moment.** The grey pin silently becomes a colored one; the friend who recommended it never hears. *(Remember, Belong)*
13. **First run's "Add your favorite places" is blank until you type.** Day 1 users who can't think of a name stall. *(Remember)*
14. Seen once: the first place opened from Home on a cold launch landed with its card collapsed. Couldn't reproduce on this branch; watch for it on device.

Things that work well: press and hold → "What's here?" → slide is fast; the To try row (nearest first, with the friend who loved it) is the best "decide" surface in the app; friend pages are clear; the score Undo on the card is the right pattern.

## Proposal: 7 changes

| # | Change | Job | Acceptance test | Status |
|---|---|---|---|---|
| 1 | **Invite link that lands on their map.** The invite carries a link (pinky.expo.app/@jess). Opening it installs or opens Pinky; after sign-in you're friends both ways (no approval: the invite was the yes), and first run ends on Jess's map, not an empty Home. | Belong | Fresh phone, tap the link: Jess's map is on screen after sign-in + 3 taps, with no waiting on Jess. | Built (f2cbd63 server, 5e865c5 app): 2 taps after sign-in in the demo. Live server checked by 17 pgTAP tests; not tried on a phone, and the link opens the app directly only after the next build and a site deploy |
| 2 | **Home shows friends from day one.** With 0 places: "Add places you love" on top, then the friends feed and To try under it. With 0 friends, an invite line. | Belong | A user with 0 places and 1 friend sees that friend's recent places on Home. | Built (4506f91) |
| 3 | **"Been there" on a friend's list.** Each row on a friend's page gets a quiet "Been?" that opens a score slider in the row. | Remember | From a friend's page, scoring a place takes 2 taps and you stay on the page. | Built (f3c3c56) |
| 4 | **Undo instead of silent deletes.** Removing from your list shows "Removed · Undo" for a few seconds; Undo brings back the notes and photos too. | Remember | Remove, then Undo: the place is back with its notes, demo and live. | Built (124cec4); live path not yet tried on a phone |
| 5 | **One place card, with friends' words.** "Friends who went" shows each friend's shared note and photo (by the week); tap a friend to open their page. | Decide | A friend's shared note shows on the card; tapping the friend opens their page. | Built (7034a34) |
| 6 | **One name: "your list".** The action is "Add to your list", the state "On your list", the row "To try". The add flow's bottom button says the same as the one above it. Stale copy goes. | Remember | No "Save for later" or "Drop a pin" left in the app. | Built (1a00a8a) |
| 7 | **"Friends' picks" on the map.** One chip on your map: friends' 8+ places you haven't been, as pins, nearest first in the sheet. Brings back the friends view as a single toggle, not the old face row. | Decide | Friday 6pm: 2 taps from the Map tab to a list of friend-loved places near you. | Built (9819a0b): 1 tap from the Map tab |

Next after these: a small moment when a list place turns to color, with "Tell Priya?" when she's the one who loved it (12); starting points in first run's blank search (13); one Lately feed (10).

## How the invite works (Oct 19)

- **Sharing.** Every "Invite a friend" asks the server for a fresh one-time code (`create_invite`) and sends the usual line plus `https://pinky.expo.app/i/?c=CODE`. Offline, it sends the line without a link.
- **Opening.** With Pinky installed (and a build that has `associatedDomains`), the link opens the app at `app/i.tsx`. Otherwise `site/i/` says to get Pinky, then come back and open the invite in it (it hands the code over by the `pinky://i?c=` link). There's no deferred deep link: someone who installs first has to tap the link again.
- **Saying yes.** The code waits on the phone through sign-in. A new user's first run opens with "Priya invited you." → See Priya's map → location → Priya's map. An existing user sees the same screen at `/i`. `accept_invite` makes them friends both ways, already accepted, and spends the code. Codes expire after 30 days, work for one person, and never across a block.
- **Before it works on a phone:** a new build (it adds the Associated Domains capability), and redeploying the site so `/i/` and `/.well-known/apple-app-site-association` are live. Both need Robert's go.
- **Oct 19, build 11:** `associatedDomains` is out of app.json for now: the App Store provisioning profile doesn't have the Associated Domains capability, and the build failed. Invite links work through the site's "open in Pinky" button (`pinky://i?c=`). To bring direct opening back: Robert enables Associated Domains on the App ID `com.robertcarrington.places` in Apple Developer (or runs one interactive `eas build` so EAS adds it and makes a new profile), then put `"associatedDomains": ["applinks:pinky.expo.app"]` back under `ios` in app.json.

## Round 2 proposals (Oct 19, for review)

On the dev board, top section, with sketches. Robert asked for gentle features: more about each place, better search, the best data (docs/PLACE_DATA.md).

1. Every place says what it is: cuisine, about what it costs, walk-in or book, one line in our words, a link to Apple's card.
2. A search that understands how you ask (kind, where, who, price, when, your words), with tags and reasons.
3. The data behind it: keep Foursquare's cuisine (free), open our verified facts to everyone (a few cents a place), Apple's card for hours (free, needs a build). Google and Yelp ruled out. Robert (Oct 19): no money on data for now; use OpenStreetMap for free facts (see docs/PLACE_DATA.md).
4. "You're at Lilia": score where you are from Home.
5. Who to go with: friends who have it on their list too.
6. Send a place to a friend (lands on their list; you see their score).
7. The check-off moment.
8. A Sunday note (weekly, never live).
9. Save from anywhere (iOS share sheet).
10. Four small fixes: list-place copy, "26 places" instead of "0 in common", first-run starting points, one Lately feed.
- **Oct 19, for build 13:** `associatedDomains` and the `expo-share-intent` plugin (share extension "Save to Pinky", `com.robertcarrington.places.share-extension`, App Group `group.com.robertcarrington.places`) are back in app.json. The first build after this must be interactive with Robert's Apple sign-in, so EAS can register the extension's App ID, the App Group and Associated Domains and make new profiles. Later builds run non-interactive again.
