# Pinky+: what it is, and the words that sell it

What's in it and why: [DESIGN.md §13](DESIGN.md). How the AI works: [§18](DESIGN.md). This file is the copy: the paywall, the App Store, and the lines to reuse. Voice: calm, specific, warm, sentence case, a friend who's been here a while (docs/BRAND.md). No hype words, no slang, no pink anywhere (the logo is all ink; Robert, Oct 12).

## The one line

**New York, planned around you.**

Backups: "Plans that know your taste." / "A friend who knows the city, on call." / "Say it like you'd text a friend."

## What it includes now

| | |
|---|---|
| **Ask Pinky** | Say what you want in plain words ("Saturday with Mo, somewhere we'd both love, under $60 each") and get 2-5 picks that land on your map. |
| **It knows your taste** | It reads your 9s and your notes (the rooms, the noise, the dishes, how hard you score) and tells you what it sees. It remembers what you tell it, like "vegetarian" or "no long waits", and you can forget any of it. |
| **Plans with your friends** | Your friends' scores, weighed by how alike you rate. "With Mo" reads both your maps and finds what you'd both love. Every face and score on a pick is real. |
| **Checked before you go** | Open when you're going, walk-in or booking, what reviewers say, real menu prices with tax and tip, the forecast, what's on tonight. |
| **A plan, not a list** | Dinner at 7:30, a bar a two-minute walk away at 9:30. On your map, sent to your friend in a tap. |
| **It comes to you** | Tonight's plan on Home, and "Plan it" on the neighborhoods at the edges of your map. |

**Coming to Pinky+, at no extra cost:** maps from people who know the city (chefs, bartenders, regulars), places loved by people who rate like you, the full leaderboard ("best coffee in Greenpoint"), and your archive.

**Always free:** your map, scores, notes and photos, your list, search, your friends' maps and comparing places, and New York's top places. Pinky+ never gates your friends.

## Paywall (in the app)

Shipped in `app/src/features/plus/Paywall.tsx`:

> PINKY+
> **New York, planned around you.**
> "Saturday with Mo, somewhere we'd both love, under $60 each." *(or what they just typed)*
>
> **It knows your taste.** Your 9s, your notes, and what you've told it.
> **Plans with your friends.** Their scores, weighed by how alike you rate.
> **Checked before you go.** Open then, walk-in or booking, real prices.
> **A plan, not a list.** Stops in order, on your map, sent in a tap.
>
> Your map, your friends' maps and search stay free. Always.
>
> Yearly $39.99 ($3.33 a month), best value · Monthly $5.99
> **[Try 7 days free]**
> Then $39.99 a year. Cancel anytime in Settings.
> Use a free plan (2 left) · Restore purchases

## App Store Connect

**Subscription group:** Pinky+
**Group display name:** Pinky+

| Product | Reference name | Display name (30 max) | Description (45 max) |
|---|---|---|---|
| `pinky.plus.yearly`, 1 year, $39.99, 7-day free trial | Pinky+ Yearly | Pinky+ (yearly) | Plans around your taste, friends and budget. |
| `pinky.plus.monthly`, 1 month, $5.99, 7-day free trial | Pinky+ Monthly | Pinky+ (monthly) | Plans around your taste, friends and budget. |

**Promoted in-app purchase** (App Store product page; image 1024x1024, the paywall's title on paper):
- Display name: Pinky+
- Description (45 max): Plans from your taste and your friends' maps.

**Promotional text** (170 max, changeable without a review):
> New: Pinky+. Say what you want ("Saturday with Mo, under $60 each") and get a plan from your taste, your friends' scores and what's open. Try 7 days free.

**App description, the Pinky+ section** (goes after the free features):

> PINKY+: NEW YORK, PLANNED AROUND YOU
>
> Ask Pinky the way you'd text a friend who's lived here for years. "Dinner near me tonight." "Somewhere like Attaboy but in Manhattan." "A whole Saturday in Brooklyn, noon to midnight." It answers with a few places, not a wall of text, and they land on your map.
>
> It knows your taste. Pinky reads your scores and your notes: the rooms you love, the noise you don't, how hard you score. It remembers what you tell it, and you can see and forget every word.
>
> It plans with your friends. A 9 from someone who rates like you counts for more. Plan for two and it reads both your maps to find places you'd both love. Every friend and score it shows is real.
>
> It checks before you go: open when you're going, walk-in or booking, what reviewers say, and what you'll actually spend, tax and tip in.
>
> It makes a plan, not a list: dinner, then a bar a short walk away. Send it to your friend in a tap.
>
> Everyone gets 3 free plans. Then Pinky+ is $5.99 a month or $39.99 a year, with a 7-day free trial. Your map, your friends' maps and search are free, always.
>
> Payment is charged to your Apple ID at confirmation of purchase. The subscription renews automatically unless it's canceled at least 24 hours before the end of the current period, and your account is charged for renewal within 24 hours before the period ends. Manage or cancel anytime in your App Store account settings. Any unused part of a free trial ends when you subscribe.
> Terms: [link] · Privacy: [link]

## Before submitting (App Review 3.1.2)

- [ ] Terms of Use (Apple's standard EULA is fine) and Privacy Policy links **on the paywall** and in the App Store metadata. The paywall doesn't have them yet: there are no URLs.
- [x] StoreKit through RevenueCat; "Restore purchases" wired; RevenueCat's webhook and the app's sync set `private.plus.active_until` through the `plus-billing` function (Dec 16, 2026). The trial is the App Store intro offer; the server-side trial is gone. Setup left: docs/APP_STORE.md §14.
- [x] The paywall's price strings come from StoreKit (localized); `PRICES` is only the demo's and the placeholder while StoreKit answers. Without trial eligibility the button says "Subscribe" (waiting on Robert's OK).
- [ ] `ANTHROPIC_API_KEY` set on the `assistant` function, or Pinky+ has nothing to sell.
- [ ] Decide: do founding subscribers keep their first price?

## Lines to reuse

- "Say it like you'd text a friend." (search placeholder, onboarding)
- "Every friend and score it shows is real." (trust, FAQ)
- "Pinky+ never gates your friends." (FAQ, press)
- "Checked before you go." (feature name)
- "A plan, not a list." (feature name)
