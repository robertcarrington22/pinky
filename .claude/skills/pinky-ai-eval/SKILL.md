---
name: pinky-ai-eval
description: Run, read and extend the Ask Pinky eval (21 real asks through the live planner with automatic checks and a "Would I go?" column). Use when asked to evaluate the AI, compare Opus 5.5 vs Sonnet 5.5 on cost and quality, check a prompt or tool change didn't regress, add eval questions, or regenerate the eval fixture from the demo seed.
---

# Ask Pinky eval

`supabase/functions/assistant/eval/` runs the exact planner the live function runs (`planner.ts` + `ground.ts`). Jess's demo map and friends stand in for the database (`fixture.json`). New places come from the real NYC directory (public `search_pois`/`nearby_pois`, or `pois_near` with a service key). The web is real. No accounts, no Pinky+ gate, nothing written.

## Run it

From the repo root:

```bash
ANTHROPIC_API_KEY=... npx deno@2 run -A supabase/functions/assistant/eval/run.ts
```

- `--model claude-sonnet-5-5` runs the cost comparison (docs/DESIGN.md §17). Run Opus 5.5 first, then this.
- `--only saturday-mo,bagel` runs a subset while iterating on the prompt.
- `--dry` uses a canned model with no API cost, to test the harness itself. Its checks are expected to fail in places.
- `--path auto|fast|full` picks the brain: auto is the fast path, handing off to the full planner like production.
- `--writer <spec>` sets the fast path's writer (`anthropic:claude-sonnet-5-5` by default, `anthropic:claude-haiku-4-5`, `groq:openai/gpt-oss-120b` with `GROQ_API_KEY`). `--intent <spec>` sets who reads the ask.
- `--research 40` first fills `eval/facts.json` (the eval's place_facts) for fixture places near the questions, at about $0.03-0.05 each, once. Without facts, timed and budget asks hand off to the full planner, which is correct but tests less of the fast path.
- `--label <name>` names the results files.

Compare runs: `npx deno@2 run -A supabase/functions/assistant/eval/compare.ts results/A.json results/B.json` writes a side-by-side table (path, picks, reply, checks, time, cost, and a "Would I go?" column).
- `SUPABASE_SERVICE_ROLE_KEY` is optional and lets `places_near` filter by kind. Use it only on Robert's machine, never in the app.

A full run costs real money (roughly $0.05-0.15 per ask on Opus 5.5 with web search, so about $1-3 for 21 asks). Get Robert's OK before running it on his key. Never ask him to paste the key into chat.

Output goes to `eval/results/<time>-<model>.json` and `.md` (git-ignored). The markdown has one section per ask:
- the reply and the taste read;
- the picks, with friends' scores and facts;
- each check marked [x] or [ ];
- any grounding fixes applied;
- **Would I go? ___** for Robert to fill in.

## Reading results

- "Checks" catch wrong facts and broken behavior. Taste is Robert's "Would I go?". Report both, and never claim quality from checks alone.
- `grounding fixes applied` means the model tried a false claim and the server caught it. Zero is the goal; nonzero but caught is safe, and still worth a prompt fix.
- Compare models on: checks passed, Robert's yes count, cost per ask, and median seconds.

## Checks (in run.ts `check()`)

Always:
- the picks exist (each was shown to the model by a tool or the fixture);
- they're inside NYC;
- friend scores and your own scores are true;
- web facts came from the web;
- never somewhere they scored 6 or under.

Per question:
- `picks:lo-hi`, `near:<minutes>` (from "you" when `here`, else the map);
- `web`, `list`, `friend:<Name>` (a pick that friend scored 8+), `friend_map` (the tool was called);
- `budget:<$>` (at most one "over"), `slots`, `vibe`, `occasion`, `category:<c>`, `not_category:<c>`;
- `edge`, `remember:<word>`, `like`, `party:<n>`, `no_private`.
- `skill:<name>`: the planner loaded that playbook (the report lists the skills each ask loaded).

## Add a question

Edit `eval/questions.json`. Each question has `id`, `ask`, either `here` (phone location, a key in `places`) or `map` (where the map looks), `now` (e.g. "Friday, October 9, 7:10 PM"), optional `history`/`memory`, and `checks`. Prefer real asks Robert or his friends would type. Every question needs at least one check that could fail.

## Regenerate the fixture

When the demo seed changes (`app/src/data/seed.ts`), run this from `app/`:

```bash
npx tsx scripts/eval-fixture.ts
```

It writes `supabase/functions/assistant/eval/fixture.json`: the snapshot the app would send, friends with taste match (`overlap()`), every visit, the edges of the map, and 364 neighborhoods.
