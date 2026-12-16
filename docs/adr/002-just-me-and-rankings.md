# 002. Do Just me scores count in New York's ranking? (S-15): proposal, waiting on Robert

Status: **proposed** (Oct 19, 2026). Nothing is built. It changes what the ranking means, so it needs Robert's yes.

## What could happen to a person

- **Just me isn't quite just me.** A Just me score is hidden from friends, but it still counts toward the city and neighborhood rankings. Nobody can see it there, but it shapes what everyone sees, and the switch's name says it stays with you.
- **Small lists can give a score away.** A neighborhood list needs only 3 raters per place. If two people who know each other both score a quiet place, they can work out roughly what the third person gave it from the published score. Today that third score can be a Just me one. The citywide list already needs 5.

## Why it happens

`leaderboard_city` (migration `20261007000003`) uses every scored visit from eligible raters, including `only_me` ones, and `leaderboard()` shows a neighborhood place once 3 people have scored it.

## Options

1. **Leave it.** DESIGN.md says the ranking "uses everyone's eligible scores anonymously", and more scores make a better list early on.
2. **Just me stays out of rankings, and neighborhood lists need 5 raters (recommended).** Just me then means exactly what it says. Neighborhood lists get shorter at first: quiet places need 5 raters before they appear.
3. **Raise the minimum only** (5 raters everywhere), and keep counting Just me. Fixes the small-count leak, not the meaning of the switch.

## What changes for people (option 2)

- Turning on Just me also takes that score out of the rankings (within 10 minutes, the next refresh).
- Some neighborhood lists show fewer places until more people score them.
- The Just me explainer can say plainly: "Only you see it. It doesn't count toward New York's rankings either."

## Cost

One migration (rebuild `leaderboard_city` with `and not v.only_me`, `raters >= 5` for neighborhoods), a pgTAP test, and the matching constant in `lib/rank.ts` for mock mode. No app build needed for the server side.

## Recommendation

Option 2. A privacy switch that leaks into a public number is the kind of thing people find out about and stop trusting the app over.
