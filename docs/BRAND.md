# Brand: pinky.

*v2, Oct 10, 2026. Full brand book with visuals: [docs/brand/index.html](brand/index.html). This is the short version for anyone writing copy or UI.*

## Status

- **Name: Pinky** (Robert's decision, Oct 10). The logo is `Pinky.` with a capital P and a pink period. In running copy the voice stays lowercase ("pinky swear you'll go").
- **Before launch:** a live App Store app called "Pinky: Make New Friends" (a video app for meeting people) exists. We still need a trademark search in our category, the App Store title `pinky: nyc places map`, and handles like @pinky.nyc.
- **The app is named Pinky** (display name, permission prompts, first run, share text, alerts, "Pinky+"), Oct 11, 2026. Internal ids stay `places` (bundle id `com.robertcarrington.places`, slug, URL scheme) so TestFlight, EAS and links keep working.

## Who and what

- **For:** young women in their first years in New York (23, Bushwick sublet, out three nights a week, trusts the group chat over reviews, allergic to cringe).
- **One line:** the group chat, but it's a map.
- **Launch line:** pinky swear you'll go.
- **Vibe:** downtown, deli paper, nail-salon pink, notes app at 2am. Funky in the words and stickers, lowkey in the product.

## Voice

Lowercase, short, a little dramatic, never mean. Use the words she uses for dating and friendship for features:

| Word | Means | Example |
|---|---|---|
| pinky | a dare | "mo sent you a pinky." / button: "pinky swear" |
| jinx | you've both been and both loved it | "jinx. you both gave lilia a 9." |
| dibs | save for later (your list) | "dibs on lilia." |
| your type | your 9s and 10s | "candlelit. cash only. your type." |
| the ick | 3 or under | "the ick. noted." |
| situationship | 4+ visits, still around a 6 | "we're not judging." |
| your ex | dropped 3+ points | "lilia used to be a 9. what happened." |
| era | 5 places in one neighborhood | "you're in your greenpoint era." |

Never say: hidden gems, leave a review, check in, your network, location data, curated, vibe-checked, foodie. Score words stay as in `lib/score.ts`.

## Color: a pinky's worth of pink

| Token | Hex | Use |
|---|---|---|
| paper | `#F6F4F0` | ground (matches app `bg`) |
| ink | `#1C1A17` | words, buttons (matches app `accent`) |
| night | `#121214` | dark mode, night posters |
| pinky | `#FF5C9D` | only the logo dot, the swear mark, the dare's "pinky swear" button and the jinx ring |
| blush | `#FBD9E6` | stickers and merch only |

Scores stay earth-toned (`lib/heat.ts`); pink never colors a score. The app's "never pink" rule stands except for the two exceptions above, **pending Robert's yes**.

## Type

**Magazine look (approved Oct 11, 2026, being built; mockups in [docs/brand/magazine.html](brand/magazine.html)):** Gloock for the logo, titles, place names and big scores; Instrument Serif italic for your own words; Instrument Sans small caps for labels, tabs and buttons. Until it ships, the app uses Hedvig Letters. Marketing only: Nanum Pen Script for scribbles, Fragment Mono for receipt-style details.

## Logo (decided Oct 10, 2026)

- **Wordmark only, no symbol: `Pinky.`** in **Gloock** (the magazine display serif), capital P, ink on white, period in pinky `#FF5C9D`. The period is the only pink. Switched from Gaegu Bold on Oct 11, 2026 so the logo matches the magazine look inside the app. (Explored and dropped: Nanum Pen Script, Gaegu, all caps.)
- **App icon:** the whole wordmark on a white tile, **installed in `app/assets` and `app.json`** (splash and Android adaptive background are white). Files and the generator are in [docs/brand/assets](brand/assets): `pinky-icon-1024.png`, `pinky-icon-dark-1024.png`, Android foreground/background/monochrome, `pinky-splash.png`, `pinky-wordmark.png` (+ `-white`). Regenerate with `python make_icons.py`.
- Gloock is SIL OFL, so it's free to ship. Long term, have a designer hand-letter the word in this style so the logo is ownable, not a typeable font.
- Retired: the Hedvig serif wordmark and the "swear" hooks mark from brand book v2.

## Rules

- No charts, Venn diagrams or infographics, in the app or the marketing.
- Never imply we know where anyone is: "we never know where you are. only where you've been, if you tell us."
- Campaign art uses places people name themselves ("the good bench at domino") unless a business agreed; members' real entries only with consent.
