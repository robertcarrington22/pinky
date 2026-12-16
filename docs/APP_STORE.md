# Pinky on the App Store: the submission checklist

*Oct 13, 2026, updated Dec 15. App Store Connect record "Pinky", Apple ID 6820272885, bundle `com.robertcarrington.places`, team L99SY4NPKT (Robert Carrington, Individual). Requirements were checked against Apple's current guidelines and help pages (sources at the end).*

**v1 is the free social map. Pinky+ is hidden** (Robert, Oct 12, 2026): the production profile sets `EXPO_PUBLIC_PLUS=0`, so Ask Pinky, the paywall, Home's Pinky+ card and "Plan it" don't appear. Pinky+ ships in 1.1 with real App Store subscriptions (section 14).

## 0. Where it stands

*Filled in on Dec 15, 2026, with Robert's OK. Version 1.0 has its text, build 28, review notes and release setting; price is free, availability is the United States, age rating 13+. The privacy answers are entered but not published. **Left:** screenshots, and what only Robert can do: publish the privacy answers, answer content rights, and type the review account's code and his contact details. Nothing has been submitted. The Free Apps agreement and the Digital Services Act status (non-trader) are active. The listing also lives in `app/store.config.json`; `metadata:push` sends it but stops at the age rating, which is answered on Apple's page.*

| | Status |
|---|---|
| Account deletion in the app (5.1.1(v)) | **Built**: Friends > Edit > Delete account. `account` edge function (deployed). |
| Block and report (1.2) | **Built**: ··· on a person (their page, a follow request, people search). Edit > Blocked to unblock. |
| Privacy policy, terms, support pages | **Written** in `/site`. Hosting: EAS Hosting at `https://pinky.expo.app` (section 3). |
| Links in the app | Sign-in (Terms, Privacy), Friends > Edit (Privacy, Terms, Support), paywall (Terms, Privacy). |
| Review account with a fixed code | **Built and seeded**: `appreview@example.com` + a demo friend. The code is in `docs/review-account.local.md` (gitignored). |
| AI consent (5.1.2(i)) | **Built**: Ask Pinky asks before the first plan is sent to Anthropic. Hidden in v1 anyway. |
| Paywall: Restore purchases, Terms, Privacy, subscription terms | **Built** (for 1.1). |
| Version | `1.0.0` in app.json (EAS auto-increments the build number). |
| Privacy manifest (required-reason APIs) | Added to app.json: UserDefaults CA92.1, FileTimestamp C617.1, SystemBootTime 35F9.1, DiskSpace E174.1. |
| Export compliance | `ITSAppUsesNonExemptEncryption: false` (HTTPS only, exempt). |
| Build SDK | Since Apr 28, 2026 uploads must be built with Xcode 26 / the iOS 26 SDK. EAS's default image for SDK 57 does this; builds 5 and 6 were accepted. |
| Screenshots | Taken by `.github/workflows/screenshots.yml` (section 5), then framed and shown to Robert before upload. Both iPhone sizes are required. |
| Current build | **Build 28** (Dec 15, 2026, commit b5c3906): adds the To try page and swipe back. In TestFlight and attached to version 1.0. |
| Privacy policy | Updated Dec 15: Places from your photos, Save to Pinky (TikTok captions), Beli import, invites, photos shared with everyone, what a place is like, sends, list and plan links, notifications. The terms and support page match. **Deployed Dec 15** (`npx eas-cli@latest deploy --prod --export-dir ../site` from app/). |

## 1. Only Robert can do these

In order of what blocks submission:

1. **Agreements, tax and banking** (App Store Connect > Business). The Free Apps agreement is enough for v1 and is **active** (Dec 15). The **Paid Apps agreement + banking + tax forms** are needed before Pinky+ (1.1).
2. **EU trader status** (App Store Connect > Business > Compliance, DSA): **active** since Oct 12. Recommendation: make v1 available in the **United States only** (Pinky's directory and neighborhoods are New York's), and declare honestly. If you're a trader (you will be once Pinky+ charges money), Apple publishes your address, phone and email on EU product pages, so use a business address or mailbox and a business number, not your home.
3. **Contact email.** The pages use robertcarrington22@gmail.com (Robert, Oct 13). Switch to an address on your domain once it exists (`/site`, then redeploy).
4. **Domain + Resend SMTP** for password-reset emails (sign-in is Apple or email + password since Oct 19, so email is only sent when someone forgets their password): buy the domain, verify it in Resend, paste Resend's SMTP settings into Supabase (Authentication > Emails > SMTP). Supabase's built-in sender allows only a few emails an hour; fine for resets at launch, not at scale. Later, move the legal pages to this domain (change `BASE` in `app/src/data/links.ts` and the URLs in App Store Connect).
5. **Sign in with Apple key, for revocation.** Apple requires revoking the Sign in with Apple token when an account is deleted. In the Apple Developer portal: Keys > + > Sign in with Apple (primary App ID `com.robertcarrington.places`), download the `.p8` once. In Supabase > Edge Functions > Secrets set `APPLE_TEAM_ID` (L99SY4NPKT), `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (the whole .p8 text). Until then, deleting still works and the app tells Apple users how to remove Pinky from their Apple ID.
6. **Test on a real iPhone** before submitting (the next TestFlight build): Sign in with Apple, the review account sign-in (section 9), delete an account (make a throwaway one), block and report the demo friend.
7. **Record a short screen video of auto check-in** (turn it on in Your list, show the "Always" prompt). Apple often asks for one for the location background mode.
8. **Fill in App Store Connect** with sections 2 to 12 (copy is below), upload screenshots.
9. **OK the build and press Submit.** No EAS build or submission happens without your go.
10. **Before launch:** delete the test accounts (section 16). Keep the review accounts.
11. **For Pinky+ (1.1):** the `ANTHROPIC_API_KEY` secret, the two subscriptions in App Store Connect, a RevenueCat account (section 14), and the founding-price decision.

## 2. Listing (App Store Connect > App Information and the version page)

| Field | Value |
|---|---|
| Name (30) | **Pinky.** (what the record is called) |
| Subtitle (30) | **Places worth remembering** |
| Primary category | **Lifestyle** |
| Secondary category | **Food & Drink** |
| Content rights | Contains third-party content, with the rights: Foursquare Open Source Places (Apache 2.0) and OpenStreetMap names (ODbL, credited on the support page and in the terms). **Not answered yet:** place cards also show photos from venues' own websites, so Robert decides this one. |
| Copyright | 2026 Robert Carrington |
| Support URL | https://pinky.expo.app/support/ |
| Marketing URL | https://pinky.expo.app/ |
| Privacy Policy URL | https://pinky.expo.app/privacy/ |
| Availability | United States (section 1, item 2) |
| Price | Free |
| iPad | Not supported (`supportsTablet: false`), so no iPad screenshots |

**Promotional text** (170 max, 158 used; editable any time without review):

> Every place you chose to keep, with your score and what you thought. Add a place in seconds, keep a list of where to go next, and compare places with friends.

**Keywords** (100 max, 95 used; comma-separated, no spaces; don't repeat words from the name or subtitle):

```
nyc,new york,map,restaurants,bars,coffee,friends,rate,journal,list,brooklyn,manhattan,food,date
```

**Description** (v1, no Pinky+):

> Pinky is your map of the city: every place you chose to keep, with your score and what you thought.
>
> You went somewhere great last month. What was it called? What did you order? Pinky remembers for you.
>
> KEEP THE PLACES YOU LOVE
> Press and hold the map, or search, to add a place. Slide a score from 0 to 10, write a line about it, add a photo. The places you love glow deep red on your map; the ones you'd skip fade to pale blue.
>
> A NOTE FOR EVERY VISIT
> Each visit gets its own dated note: who you were with, what to order next time. Search finds the bar with the red booths even when you've forgotten its name.
>
> YOUR LIST
> Save the places you want to try. When you go, score it and check it off. Turn on auto check-in and Pinky notices when you've spent a while at a place on your list and adds the visit for you. It saves that visit, never your route.
>
> SAVE IT FROM ANYWHERE
> Saw a place in a video or a post? Share it to Pinky and it lands on your list with a note of where you saw it. Pinky can also suggest places from where your recent photos were taken.
>
> COMPARE PLACES WITH FRIENDS
> Follow friends and see their maps next to yours: the places you both love, what they rate highly that you haven't tried, and how closely your taste matches.
>
> PRIVATE BY DEFAULT
> Your map stays yours until you approve a follower. Notes stay private unless you share them. Pinky never shows anyone where you are and never keeps a location trail. Block or report anyone, any time.
>
> Starting in New York.
>
> Terms: https://pinky.expo.app/terms/
> Privacy: https://pinky.expo.app/privacy/

(No other apps' names: guideline 2.3.7.)

The 1.1 description adds the Pinky+ section from [PINKY_PLUS.md](PINKY_PLUS.md) and Apple's standard EULA link (section 14).

## 3. Privacy policy, terms and support pages

- Source: `/site` (`index.html`, `privacy/`, `terms/`, `support/`, `style.css`), plain HTML in the app's paper and ink.
- Hosting: EAS Hosting on the `places` EAS project, alias `pinky.expo.app`:
  ```bash
  npx eas-cli@latest deploy --prod --export-dir ../site
  ```
  (run from `app/`; the first deploy used `--dev-domain pinky`).
- In the app: `app/src/data/links.ts`.
- What the policy says comes from the code and schema (sections 7 and 8). Update it when data practices change: Pinky+ billing, analytics, a new provider.

## 4. Build and binary

- `eas build -p ios --profile production --auto-submit --non-interactive`, **only with Robert's OK**. Production: live backend (`EXPO_PUBLIC_MOCK=0`), Pinky+ hidden (`EXPO_PUBLIC_PLUS=0`), version 1.0.0, build number from EAS (remote, auto-increment).
- Export compliance: answered in the binary (`ITSAppUsesNonExemptEncryption: false`), so App Store Connect won't ask.
- Info.plist strings (app.json) are specific and say why (5.1.1(ii)): When In Use ("centers the map on you…"), Always ("With auto check-in on, Pinky notices…"), camera and photos ("…keep with your notes").
- Check the email from App Store Connect after the upload for ITMS warnings (privacy manifest, missing reasons). Builds 5 and 6 were accepted.

## 5. Screenshots

Apple's current spec (read Dec 15, 2026): the required iPhone size is now **Dynamic Island, medium** (1206 x 2622 or 1179 x 2556), plus either **Dynamic Island, large** (1320 x 2868, 1290 x 2796 or 1260 x 2736) or Face ID, large (1284 x 2778). We make the two Dynamic Island sets. 1 to 10 per size, PNG or JPEG, no transparency. No iPad set (iPhone only).

**Six shots, in this order** (a short caption above each, in Gloock on paper, the screen below; captions in Pinky's voice):

| # | Screen | Caption |
|---|---|---|
| 1 | Map, zoomed to Williamsburg/LES, the review account's pins in heat colors | **Your map of the city.** |
| 2 | A place card (Lilia): score 9.4, dated notes, a photo | **Remember what you thought.** |
| 3 | Adding a place: the score row mid-slide ("obsessed") | **Score it in a second.** |
| 4 | Your list with a few checked off | **Keep a list. Check it off.** |
| 5 | Mo Demo's page: "You've both been to…" and their loves | **Compare places with friends.** |
| 6 | Home: the greeting, To try with cover photos, Your places with the filter open | **Your New York, kept.** |

**How to capture:** `.github/workflows/screenshots.yml` builds the real app with the demo data (Jess and friends, no real person) and drives it on iPhone 17 Pro Max and iPhone 17 Pro simulators on GitHub's Macs, Apple Maps included (`store/shots`). It runs when `store/shots` changes and returns the pictures as an artifact. Venues' own photos are left out of that build: they aren't ours to advertise with. The web preview is never used for the store: its map isn't the app's (2.3.3).

**App Preview video**: optional; skip for v1.

## 6. Age rating (App Store Connect > App Information > Age Rating)

Apple's questionnaire changed in 2025 (new 13+, 16+ and 18+ ratings) and again by Dec 2026 (social media, shared location, dating). Answers for v1:

| Question | Answer |
|---|---|
| Parental controls / age assurance | No / No |
| Unrestricted web access | No |
| User-generated content | **Yes**: names, photos and notes shared with approved followers, and photos you choose to share with everyone on Pinky (without your name). Report (people and photos) and block are in the app |
| Messaging and chat | **Yes**: you can send a friend a place with a note (140 characters), and they see it on their Home |
| Social media | No: no likes, comments, reposts or feed that spreads people's posts to strangers; friends' places show only to followers you approved, and a photo shared with everyone shows only on that place's card. If Robert would rather answer Yes, the rating is the same 13+ |
| Shared location | No: nobody ever sees where you are; check-ins show a week, not a time |
| Dating and relationships | None |
| Advertising | No |
| Alcohol, tobacco or drug use or references | **Infrequent/Mild** (bars and wine bars are places people save) |
| Gambling, simulated gambling, contests | None |
| Violence, horror, sexual content, nudity, profanity, mature themes | None |
| Medical or treatment information | None |

Expect **13+**. The terms and privacy policy say 13+ to match.

## 7. App Privacy ("nutrition label")

From the code and schema (`supabase/migrations`, `app/src/data/live`), v1 with Pinky+ hidden. No analytics, crash reporting or ad SDKs are in the app (checked: no PostHog, Sentry, Firebase or Amplitude). **Tracking: No.**

**Data used to track you: none.** For every type below: **linked to the user**, **not used for tracking**, purpose **App Functionality** only.

| Category > type | Collected? | What it is |
|---|---|---|
| Contact Info > Email Address | Yes | Sign-in (email and password, or Apple's relay address) |
| Contact Info > Name | Yes | Your display name and handle |
| Contact Info > Phone Number | Yes | Only if you add it (Friends > Edit), so friends can find you from their contacts; stored as a hash, never shown |
| Identifiers > User ID | Yes | Your account id |
| Identifiers > Device ID | Yes | The push token, only if you allow notifications (`push_tokens`) |
| User Content > Emails or Text Messages | Yes | The short note you can send a friend with a place |
| User Content > Photos or Videos | Yes | Photos on notes (including the ones you share with everyone), profile picture |
| User Content > Other User Content | Yes | Places you add, scores, notes, lists and plans (with the names voters type), what a place costs and is good for, follows, blocks and reports |
| Location > Precise Location | Yes | The places you save, and visits auto check-in records, with their coordinates. The phone's own location isn't stored |
| Location > Coarse Location | No | Search uses the map's position for that request only |
| Search History | No | Searches aren't stored |
| Photos metadata (where photos were taken) | No | Read on the phone for Places from your photos; only a spot goes to the place lookup for that request, nothing stored |
| Contacts | Yes: App Functionality, linked, not tracking | Apple counts a social graph as Contacts, and Pinky stores who follows whom. The address book itself is still not kept: "Find friends from your contacts" sends one-way hashes and stores only the time |
| Health, Financial, Browsing, Purchases, Diagnostics, Usage Data, Sensitive Info, Other | No | |

**For 1.1 (Pinky+):** add **Purchases > Purchase History** (App Functionality) and the AI's memory (short facts you tell it) under **Other User Content**. Questions and the map summary go to Anthropic only to answer and aren't stored, so they're not "collected" under Apple's definition, but the consent screen and policy disclose them (5.1.2(i)).

## 8. Account deletion (5.1.1(v))

- **Where:** Friends tab > **Edit** next to your name > **Delete account** (with Sign out, and the Privacy, Terms and Support links).
- **What it does** (`supabase/functions/account`, `delete_user_data` in `20261013000031_app_store.sql`):
  1. Signed in with Apple: Apple asks you to confirm once more. That gives the server a fresh authorization code, which it uses to **revoke Pinky's token** with Apple's REST API (needs the key from section 1, item 5).
  2. Deletes your photos and profile pictures from Storage.
  3. Deletes score history, dares, and places only you had (a spot you named yourself at a place nobody else saved).
  4. Deletes the auth user, which cascades to your profile, visits, notes, list, follows, blocks, Pinky+ state and the AI's memory of you.
- Immediate, with a confirmation ("Your account is deleted"). Apple users whose token couldn't be revoked are told how to remove Pinky in Settings.
- When Pinky+ billing lands: before deleting, tell subscribers that billing continues through Apple and link to Manage Subscriptions (Apple's account-deletion guidance).
- Tested: 24 pgTAP checks (`supabase/tests/app_store.test.sql`) on the live project in a rolled-back transaction, and the deployed function rejects calls without a token (401). A full delete on a device is in Robert's checklist (section 1, item 6).

## 9. Demo account for App Review

Pinky signs in with Apple or an email and password. The review account's password is a fixed code, so it never needs an inbox:

- **Account:** `appreview@example.com` ("Alex Rivera", @pinky.review), seeded with 12 real NYC places, 10 notes, 2 on the list, and a mutual follow with **Mo Demo** (@pinky.demo, 7 places). Seed: `supabase/seed/review_account.sql`.
- **Sign-in:** tap **Have an account? Sign in**, enter the email and the fixed 6-digit code as the password. The `review-login` edge function checks it against a sha256 in `private.review_login` and returns a one-time sign-in token; 10 failed tries an hour lock it.
- **The code** is in `docs/review-account.local.md` (gitignored). In App Store Connect > App Review Information: Sign-in required, User name `appreview@example.com`, Password = the code. To rotate it, the file has the SQL.
- Keep both accounts after launch: every update is reviewed.

## 10. Notes for App Review (App Review Information > Notes)

> Pinky is a personal map of the places people choose to remember, with a 0-10 score and notes, shared only with friends they approve.
>
> SIGN IN: Use the demo account. Tap "Have an account? Sign in", then enter appreview@example.com and the password above. Sign in with Apple also works.
>
> FIRST RUN: the last step asks you to invite a friend. It's optional: tap "I'll invite someone later".
>
> TO TRY: Map tab: tap a pin to see its notes; press and hold anywhere to add a place and score it; the magnifier in the tab bar searches. Home: what's on your list, what friends are saying, and all your places with a filter. Friends tab: Mo Demo, a demo friend; tap him, then "See Mo's map" to compare places. Share sheet: share a TikTok or web link to "Save to Pinky" to add that place to your list.
>
> PHOTOS: Photos access is optional. Pinky reads where recent photos were taken, on the phone, to suggest places you've been; only the place lookup leaves the phone and nothing about the photos is stored. Contacts access is optional and only for "Find friends from your contacts" (one-way hashes, nothing kept).
>
> ACCOUNT DELETION: Friends tab > Edit (next to your name) > Delete account.
>
> SAFETY: Friends tab > tap Mo Demo > ··· (top right) > Report or Block. Follow requests and search results have the same ··· menu. Photos people share with everyone have a Report button when you open them; two reports hide a photo. We review reports within 24 hours. Friends > Edit > Blocked lists blocked people.
>
> LOCATION: "When In Use" centers the map. "Always" is requested only if the user turns on Auto check-in (Map > Your list > Auto check-in). It uses iOS region monitoring (geofences around up to 20 places on the user's own list) to add a visit after about 10 minutes there, even when the app is closed. That is why the app declares the location background mode; expo-location's geofencing requires it. Pinky never records a route, never stores the device's location, and never shows anyone's location to others.
>
> Pinky+ (an AI planner) is not in this version.

## 11. Background location (2.5.4, 5.1.1)

- **Why it's there:** auto check-in (`features/autopin`) uses `startGeofencingAsync`: iOS region monitoring around the ~20 list places nearest you. expo-location refuses geofencing without `UIBackgroundModes: location` (checked in `node_modules/expo-location/ios/LocationModule.swift`), hence `isIosBackgroundLocationEnabled: true`.
- **Off by default, opt-in** from Your list, with its own explanation and the "Always" prompt only then.
- **Stored:** only the visit (place + date), never coordinates or a route (`lib/arrivals.ts`).
- If App Review pushes back: send the video (section 1, item 7). Fallback for a quick approval is a build with `isIosBackgroundLocationEnabled: false` and auto check-in hidden.

## 12. User-generated content (1.2)

Apple requires: a way to filter objectionable content, report it, block abusive users, and published contact info.
- **Report:** ··· > Report > a reason (harassing, offensive, impersonation, spam, something else) into `private.reports` (20 a day per account).
- **Block:** ··· > Block. It ends follows both ways, hides each from the other's search, blocks new follow requests and cuts map access (`blocked_between` in `can_see`). Unblock in Friends > Edit > Blocked.
- **Who sees what:** a map is private until you approve a follower; notes are private unless shared. A photo can also be shared with everyone on Pinky, one at a time, without your name.
- **Photo reports:** Report on any photo someone else shared, into `private.photo_reports` (20 a day). Two reports take the photo down at once.
- **Terms:** no tolerance for objectionable content or abuse; reports reviewed within 24 hours (`site/terms`).
- **Robert's routine** (daily until there's a better tool), in the Supabase SQL editor:
  ```sql
  select r.id, r.created_at, r.reason, r.detail, r.reported_handle, p.display_name, p.avatar_url
  from private.reports r left join profiles p on p.id = r.reported_id
  where r.status = 'open' order by r.created_at;
  -- act: delete the offending note or photo, or the account; then
  update private.reports set status = 'actioned', resolved_at = now() where id = <id>;
  ```
  ```sql
  -- Reported photos. Look at each one; to take it down for good, turn photo_public off (or delete the thought).
  select r.photo_path, count(*) as reports, array_agg(r.reason) as reasons, max(r.created_at) as latest, t.id as thought_id, t.user_id
  from private.photo_reports r left join thoughts t on t.photo_path = r.photo_path
  where t.photo_public group by r.photo_path, t.id, t.user_id order by latest desc;
  ```
  Next step: email Robert on each new report (a database webhook to Resend once the domain exists).

## 13. Sign in with Apple (4.8)

- Offered on iPhone next to email (`expo-apple-authentication`, `usesAppleSignIn: true`); the provider is enabled in Supabase.
- Revocation on deletion: section 8 (needs the key).
- **Untested on a device.** Test before submitting (section 1, item 6).

## 14. Pinky+ in 1.1: subscriptions

Not in v1. To ship it:
1. **App Store Connect:** subscription group **Pinky+**; products `pinky.plus.yearly` ($39.99/yr) and `pinky.plus.monthly` ($5.99/mo), each with a 7-day free-trial introductory offer. Display names, descriptions and promotional copy: [PINKY_PLUS.md](PINKY_PLUS.md). Each product needs a review screenshot (the paywall) and review notes.
2. **Billing (built Dec 16, 2026, branch claude/project-thread-wnfz5v):** RevenueCat (`react-native-purchases` ~11.1, the last line that supports RN 0.86; 12.x needs RN 0.88). `app/src/data/billing.ts` buys, restores and reads the localized prices and trial eligibility; the `plus-billing` edge function re-reads RevenueCat with the secret key and sets `private.plus.active_until` (migration `20261216000075_plus_billing.sql`, which also drops `plus_start_trial`). Needs a new native build. Setup:
   - RevenueCat: a project with the iOS app (bundle `com.robertcarrington.places`) and an App Store Connect in-app purchase key; entitlement **`plus`** with both products; the **current** offering with an **Annual** and a **Monthly** package.
   - App: `EXPO_PUBLIC_REVENUECAT_IOS_KEY` (the public `appl_…` key) in the production profile (eas.json). Without it a live build hides Pinky+.
   - Server: function secrets `REVENUECAT_SECRET_KEY` (v1 secret key `sk_…`) and `REVENUECAT_WEBHOOK_AUTH` (a long random string); apply the migration; deploy `plus-billing` with `verify_jwt` off.
   - RevenueCat webhook: URL `https://trtxtjilbucfbscdftej.supabase.co/functions/v1/plus-billing`, Authorization header = `REVENUECAT_WEBHOOK_AUTH`. Send a test event; it should answer 200.
3. **Paywall (3.1.2)** already shows the plan name, length and price, the trial, auto-renewal terms, Restore purchases, and Terms of Use and Privacy links. Keep it that way.
4. **Metadata:** the Pinky+ section of the description, the subscription disclosure paragraph, and a link to Apple's standard EULA (https://www.apple.com/legal/internet-services/itunes/dev/stdeula/) in the description. Our terms cover the service.
5. **AI:** set `ANTHROPIC_API_KEY`; the consent screen (5.1.2(i)) is built; update the App Privacy answers (section 7); run the eval.
6. Production profile: `EXPO_PUBLIC_PLUS` back to unset/1.
7. Account deletion: add the "your subscription continues through Apple" warning and the Manage Subscriptions link.

## 15. Accessibility Nutrition Labels

Optional for now (Apple says they'll become required). Skip for v1, or claim only what's verified on a device (Dark Interface: yes; VoiceOver and Larger Text need a real audit first).

## 16. Launch-day cleanup

- **Delete the test accounts** `pinky.test.a|b|c@example.com` (@anatest, @bentest, @camtest). They feed the dev board's live demo, so do this last. In the SQL editor:
  ```sql
  select delete_user_data(id) from auth.users where email like 'pinky.test.%@example.com';
  ```
  then delete the three users in Authentication > Users (that cascades the rest), and their folders in Storage `photos` and `avatars`.
- Keep `appreview@example.com` and `demo.friend@example.com`.
- Clear the stray `deploy-check` edge function in the dashboard (the MCP can't delete it).

## Sources

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) (1.2, 2.3, 2.5.4, 3.1.2, 4.8, 5.1.1, 5.1.2(i) on third-party AI, updated Nov 13, 2025)
- [Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app)
- [Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
- [Age ratings update](https://developer.apple.com/news/) (13+, 16+, 18+; questions due Jan 31, 2026)
- [EU Digital Services Act trader requirements](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements)
- [SDK minimum requirements](https://developer.apple.com/news/upcoming-requirements/) (Xcode 26 / iOS 26 SDK from Apr 28, 2026)
- [Accessibility Nutrition Labels](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels)
- [TechCrunch on 5.1.2(i)](https://techcrunch.com/2025/11/13/apples-new-app-review-guidelines-clamp-down-on-apps-sharing-personal-data-with-third-party-ai)
