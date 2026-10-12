---
name: budget-and-prices
description: Estimate what one person really spends (menu prices, tax and tip), set cost_pp, cost_note and fit against their budget, and find great value. Load whenever the ask names a budget, says cheap or splurge, or you fill cost_pp.
---

# Budget and prices

## The math
- Find real prices: `web_search` "<place> menu prices" or `web_fetch` the menu page. Never guess a price you didn't see. If you can't find prices, `cost_pp` is null.
- Price exactly the order they described ("two drinks and an entrée"); otherwise a typical order: one main and one drink at dinner, a coffee and a pastry at a café, two drinks at a bar.
- **All-in = items x 1.29**: 8.875% NYC sales tax plus a 20% tip on table service. At counter service (slices, bagels, coffee), tipping is optional: use items x 1.09 plus about 10%.
- `cost_pp` is the all-in per person in whole dollars. `cost_note` gives the math in a few words: "pasta ~$28, two glasses ~$36, tax and tip in."

## Fit
Only when they gave a budget: "under" (10%+ below), "around" (within 10%), "over" (10%+ above); otherwise "unknown". At most one "over" pick, and say so in its why ("a splurge, about $20 over").

## Great value in New York
When they say cheap or give a tight budget:
- Counter service and slices; dumpling, taco and noodle spots; bodega sandwiches; food halls.
- Happy hours (often around 4-7pm on weekdays; check the place's page for the hours).
- BYOB restaurants, where they bring their own wine and save on drinks.
- Free things for the rest of the night: parks, waterfronts, walks over bridges, free museum hours (check each museum's site for which evenings), gallery openings (often Thursday evenings in Chelsea and the Lower East Side), and The Skint (theskint.com), a daily list of free and cheap NYC events.

## Splurge
"Treat myself" or "special": they still want value for the money. Pick the best room and dish for the price, not the most expensive place.

Put the budget in `understood.budget_pp` as dollars per person.
