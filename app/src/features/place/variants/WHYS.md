# Place card variants: the why for every choice

Dev only (Dec 2, 2026). Compare on the web preview with `?card=ledger`, `?card=diary` or
`?card=decide`, or tap the chips under the card in a dev build. All three keep every function of
the current card (rescore with Undo, check-off, add a thought and photo, send, directions, share,
list, been again, Just me, friends, photos). They share one logic file (`shared.tsx`, lifted
from `PlaceCard.tsx` as is); what differs is the head, the order, and what's tucked away.

Things all three do, and why:

- **The name never shares a line with the score.** That's where the clipping came from: a 36 pt
  name and a 70 pt score splitting 339 pt. The name now has the full width and wraps.
- **Smaller type, same voice.** Name 26–30 (was 36), score 28–44 (was 70). Still the serif for the
  name, the score and her words only; the sans for everything else; hierarchy by size and ink.
- **Nothing truncates with an ellipsis** except where a tap expands it (Diary's long note, Decide's
  two-line "Last time"). Kind · neighborhood wraps ("Prospect Lefferts Gardens" gets a second line).
- **No big dash for a place that isn't hers.** An empty "–" at display size reads as a broken
  score. The line says what's true in words ("not yours yet · 1 friend went").
- **Checked at 375 and 320** with long names, a 10, a sent place, a list place, a place of hers.

## Ledger (`ledger`, Ledger.tsx): the glance card

- Kind and neighborhood sit above the name, small: she tapped a pin, so "which one is this" is
  confirmed before she reads the name.
- The name has the full width and wraps, serif 30: nothing sits beside it, so "Los Tacos No. 1 at
  Chelsea Market" just takes two lines.
- The score is on its own line right under the name, serif 44 in its temperature: still the first
  color her eye lands on, and "10" or "8.7" can't squeeze anything.
- Her word and her record sit beside the score ("great", "3 visits · since Oct 3"): one glance
  reads left to right as a sentence, "8.7, great, three visits".
- Hours, address and friends are rows with an icon each and hairlines between, like Apple Maps:
  deciding to go, she scans one column of icons instead of parsing a paragraph.
- Hours first, in ink when open and gray when closed: "can I go now" is answered by tone before
  she reads the time.
- The address row is the Directions tap (the chevron says so): the thing she'd do with an address
  is go there, and it's in thumb reach at half sheet.
- Friends are one row (faces, then "Priya 9 · Mo 8.5") that can wrap to two lines: enough to
  decide; their notes stay at the bottom where reading them is a choice.
- Four actions in equal columns, icon over word: equal columns can't wrap or clip at 320 the way
  a row of pills does, and every target is the same big size.
- The slider comes after the actions under a "Your score" label: rescoring is rarer than
  checking, and a labelled slider lower down can't be nudged by a stray scroll.
- Tags, links and the map credit move to the bottom ("About this place"): she needs them rarely,
  so they don't push her own words down every time.
- Motion: name, score line, then rows fade up 60 ms apart, once. It appears in reading order.

**Best for:** the everyday tap on a pin. She wants her score, whether it's open, and the way
there, in about two seconds, and she may be walking. It's the closest to the current card and to
Apple Maps, so it's the safest default; it's the least expressive of the three.

## Diary (`diary`, Diary.tsx): her words first

- Her record ("3 VISITS · SINCE OCT 3") is the first line, as a postmark: before anything else
  the card says "this one is yours, and since when".
- The name is smaller (serif 26): she opened her own place and knows its name; it's the title of
  the page, not the news.
- Her newest thought is the biggest text on the card (serif 22): DESIGN.md §11, "the score is
  the summary, the thought is the memory". "Sit at the bar, get the mafaldini" is what she needs
  standing outside.
- Five lines, then "More": a long note can't push the compose box off the half sheet, and her
  words are never cut for good.
- Its date and the share toggle sit right under it: "when did I say that" and "can friends see
  it" are answered where the note is.
- Not been yet and nothing written: the note a friend sent with it, or a friend's shared note,
  leads instead, with their face. On her list, the reason is usually someone else's words.
- The score is one row under the words (serif 30, its word beside it): a glance away, and it
  reads as the summary of what's above.
- The slider is folded behind that row ("Change") once the place has a score: rescoring is rare,
  and an always-live slider under a scrolling thumb is how scores change by accident. It opens
  by itself for list and unscored places, where scoring is the job, and stays open while "Was 9 ·
  Undo" is showing.
- The compose box comes straight after, inside the first half sheet: the most common thing she
  does on her own place after a visit is add a line, so it takes no scrolling.
- Actions are small outlined pills that wrap, under the writing; Share is the icon alone so the
  four fit one row at 375: this card is for reading and writing, going somewhere is second.
- Hours, address and links are grouped lower as "Before you go": she's been, so they're
  reference; the address row is still the Directions tap.
- Motion: her words fade up after the name, like turning to the entry; the slider unfolds with
  the same fade.

**Best for:** right after a visit, and when she's telling a friend about a place or going back.
It makes the app feel like her journal rather than a ratings app, which is the product's point.
It's the weakest for "is it open, how do I get there" (one scroll away), and it hides the slider
one tap deep, which is a real trade for people who rescore often.

## Decide (`decide`, Decide.tsx): should we go?

- Kind and neighborhood above the name, the name wrapping at serif 28: for a place she hasn't
  been, "what is it and where" is half the decision.
- Her own standing is one line under the name ("8.7 great · 2 visits", or "ON YOUR LIST · SAVED
  JUN 30"): if she's been, that settles most of it; if not, it says why she's looking at it.
- One panel holds "can I go right now": hours largest (ink when open, gray when closed), distance
  on the same line when she's sharing location, address under it. These are the facts that rule
  a place out, so they're together and before any opinion.
- Directions is the one filled button, inside that panel: when the answer is yes, the next tap is
  right under the facts that made it yes.
- The list button sits beside it, outlined (or "Been again" if she's been): "not tonight, but
  keep it" is the other outcome of deciding.
- A friend who sent it comes next, their note as a quote: a personal "you'd love this" outweighs
  any score, and she should see whose idea it was first.
- Friends' takes (face, score chip, shared words) are near the top, not the bottom: people she
  trusts are the review system here.
- "On Mo's list too · Go with Mo" follows the takes: once she's leaning yes, who to go with is
  the next thought.
- "Last time" is two lines of her own words: enough to remember the order, the rest is below.
- The slider sits lower, labelled "Been? Slide to score it": here scoring happens after the
  decision, so it isn't the first control under her thumb.
- Send and Share are quiet pills after the slider: deciding is often a group chat away, but
  they're secondary to going.
- Motion: the panel, then the friend's note and takes fade up in reading order, once.

**Best for:** places on her list, places a friend sent, and places she's never been, on the
evening she's choosing where to go. It's the least good for her own favorites, where her score
and words should lead. If Robert likes it, the natural version is to use Decide for places she
hasn't been and Ledger or Diary for places she has, picked by status rather than by a setting.
