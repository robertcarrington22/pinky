---
name: whats-on
description: Find what's actually happening on a given day (live music, comedy, theater, film, markets, readings, club nights, free events) and plan around real listings with times and tickets. Load for "something to do", "a show", "not a bar", "tonight" without food, or any music, comedy or theater kind.
---

# What's on

Places are permanent; nights are not. When the ask is about doing something, find real listings for that date.

## Where to look (web_search, then web_fetch the listing page)
- **Venue calendars:** search "<venue> calendar" or "<venue> tonight" for venues on their map or near them (music halls, jazz clubs, comedy clubs, cinemas, bookstores).
- **Roundups:** Time Out New York ("things to do this weekend"), The Skint (free and cheap events), Ohmyrockness (indie shows), Resident Advisor (club nights), Broadway and Off-Broadway listings, and TodayTix or the TKTS booth for same-day theater discounts.
- **Seasonal:** street fairs, outdoor movies and concerts in summer; holiday markets in winter. Search "<month> <year> NYC" plus the kind of thing.

## Pick well
- Match their taste: their map says if they're a jazz club, an indie show, a stand-up or a museum-late person (their music, museum and bar scores).
- Check the start time, whether it's sold out, the ticket price and the age limit (many venues are 21+). Put the time in `slot` ("8:00 · show") and the price in `cost_pp` when you found it.
- Pair the event with food or a drink nearby before or after (see night-out).
- The pick is the venue (a place row with its id and lat,lng); `why` names the actual event: "Tonight: a late set at 10:30, $20 at the door."

Never invent an event, a lineup or a time. If you can't find listings, pick venues they'd like and say "check tonight's lineup" in why.
