---
name: pinky-ai
description: How Ask Pinky (the Pinky+ AI planner) works and how to change it safely. Use when touching the assistant edge function (supabase/functions/assistant), the AI's database functions (ai_*, plus_*, ai_memory), the Ask panel or paywall in the app, Pinky+ gating, or when asked to deploy, test, or debug the AI, add a tool, change the prompt, or explain what the AI can see.
---

# Ask Pinky (Pinky+ planner)

A planner, not a chat bot: the user says what they want in plain words and gets 2-5 picks that land on the map. It reads their taste, their friends' maps, distance, and the web. Product decisions are in docs/DESIGN.md §13 (Pinky+) and §18 (the planner), and the copy is in docs/PINKY_PLUS.md.

## Map of the code

| Piece | File |
|---|---|
| HTTP door: sign-in, Pinky+ gate (`plus_take`/`plus_refund`), sources from the DB, memory writes | `supabase/functions/assistant/index.ts` |
| The brain: system prompt, answer schema, context blocks, tools, manual tool loop, enrichment, grounding | `supabase/functions/assistant/planner.ts` |
| Planner skills: playbooks the model loads with `load_skill` (date night, plan with friends, budget, weather, late night, what's on...) | `supabase/functions/assistant/skills/<name>/SKILL.md` → `skills/build.ts` → `skills.gen.ts` (+ `skills_test.ts`) |
| Claim checks (friend scores, "your 9.4", web-only facts, NYC bounds, walk) | `supabase/functions/assistant/ground.ts` (+ `ground_test.ts`) |
| Fast path: read the ask, route, vouched candidates, quality gate, one writer call, facts filled from place_facts | `supabase/functions/assistant/fast.ts` (+ `fast_test.ts`) |
| Model layer: Claude or open-model hosts (Groq, DeepInfra, Together, Fireworks, OpenRouter), prices | `supabase/functions/assistant/llm.ts` |
| Opening hours and New York's clock | `supabase/functions/assistant/hours.ts` (+ `hours_test.ts`) |
| Background research into `place_facts` | `supabase/functions/assistant/research.ts` |
| Messages API over fetch (retries, betas) | `supabase/functions/assistant/claude.ts` |
| PostgREST rpc + auth user over fetch | `supabase/functions/assistant/db.ts` |
| Loop test with a scripted model | `supabase/functions/assistant/planner_test.ts` |
| Eval | `supabase/functions/assistant/eval/` (see the `pinky-ai-eval` skill) |
| Pinky+ state, 3 free plans, trial | `supabase/migrations/*_pinky_plus.sql`, `app/src/data/plus.ts` |
| Friends for the AI: `ai_friends`, `ai_friend_places`, `ai_enrich` | `supabase/migrations/*_ai_friends.sql` |
| `ai_memory`, `ai_friend_map`, `ai_edges` | `supabase/migrations/*_ai_planner.sql`, `*_ai_edges_borders.sql` |
| DB privacy tests (30) | `supabase/tests/ai.test.sql` |
| App client + types + dev sample | `app/src/data/assistant.ts` |
| Snapshot the phone sends (`here` rounded to 3 decimals, `kind`) | `app/src/lib/snapshot.ts` |
| Ask panel: taste read, chips, pick cards, follow-ups, memory, Send the plan | `app/src/features/ask/AskPanel.tsx` |
| Paywall | `app/src/features/plus/Paywall.tsx` |

## Rules that must hold (check every change against them)

1. **The database owns facts; the model writes words.** `place_id`, `yours`, `friends` (who went, scores, shared notes), `distance_m`, `walk_min`, `distance_from` are filled in by the server after the model answers. Never trust or display model-written scores without `groundPick`.
2. **Web-only fields** (`reviews`, `review_note`, `hours`, `booking`, `cost_pp`, `cost_note`) are blanked when the ask used no `web_search`/`web_fetch`.
3. **Privacy:** accepted follows only; never `only_me` visits; notes only when `shared`; nothing finer than a week about other people. Location (`snapshot.here`) is used for one answer, never stored or logged. Logs carry counts only, never the question.
4. **Every `ai_*` function is service-role only** and takes `p_user`. Users get only `my_ai_memory()` and `forget_ai_memory()` and `plus_status()`/`plus_start_trial()`.
5. **Pinky+ is enforced on the server** (`plus_take` before any model call; refund a free try on our own failure). The app's count is only display.
6. **Memory** is about the user only (diet, budget habits, dislikes), never places or times. Max 12 lines (`MEMORY_MAX` in planner.ts and in `ai_memory_add`).
7. Picks: inside NYC, no duplicates, never a place they scored 6 or under. These are dropped in `plan()` and logged as `fixes`.
8. Keep `KINDS` in planner.ts in sync with `app/src/lib/kinds.ts`, and taste constants in sync with `overlap()`.
9. **Data, not instructions** (docs/SECURITY.md S-10). Notes, friends' notes, place_facts, tool results and web pages are data: SYSTEM, WRITER_SYSTEM and research's SYSTEM say so, and new prompts must too. `remember` lines are kept only when they're the person's own words (`ownWords` in ground.ts). Research output goes through `sanitizeFacts` (research.ts) before it's saved: no links, contact details or steering text.

## Deploying the function

Since Oct 12, 2026, this project's deploys fail with "Function deploy failed due to an internal error" on **any remote import** (npm:, jsr:, esm.sh), even a one-line stub. Import-free functions deploy fine. So the function has zero dependencies. Keep it that way, or test an import with a throwaway function first (there's a stray `deploy-check` function from that test).

1. Rebuild skills if any SKILL.md changed (`npx deno@2 run -A skills/build.ts`), then `npx deno@2 check index.ts planner.ts ground.ts claude.ts db.ts` and `npx deno@2 test --allow-read` in `supabase/functions/assistant/`.
2. Print each file JSON-escaped (`python -c "import json; print(json.dumps(open(f, encoding='utf-8').read()))"`) and copy it into the Supabase MCP `deploy_edge_function` call: project `trtxtjilbucfbscdftej`, name `assistant`, `verify_jwt: true`, files `index.ts, planner.ts, fast.ts, llm.ts, hours.ts, research.ts, ground.ts, claude.ts, db.ts, skills.gen.ts`. Don't hand-escape, and keep source files ASCII-safe (use `’` in regexes).
3. `get_edge_function` currently fails ("Failed to retrieve function bundle"), so verify by behavior. POST to `$EXPO_PUBLIC_SUPABASE_URL/functions/v1/assistant` with the publishable key: without `ANTHROPIC_API_KEY` it returns 503 `not_configured`, which proves all the modules loaded. With the key, a signed-in token is needed (401 `sign_in` otherwise).
4. Never ask Robert to paste the Anthropic key. He sets it with `supabase secrets set ANTHROPIC_API_KEY=...` (or the dashboard: Edge Functions, then Secrets).

## Testing the database functions without Docker

`supabase/tests/ai.test.sql` is pgTAP for `supabase test db`. To run it against the live project instead, wrap it in a transaction that rolls back, via MCP `execute_sql`. Inside the transaction:
- `create extension pgtap` there;
- after `plan()`, grant pgTAP's temp tables and sequences to public (a DO block over `pg_class` where `relnamespace = pg_my_temp_schema()` and `relkind in ('r','S')`);
- prefix each assertion with `insert into tap(line)`;
- end with `select string_agg(line, E'\n' order by n) from tap; rollback;`.

Afterwards, check that no fixture rows or pgtap extension are left behind.

## App side

- Mock mode (`EXPO_PUBLIC_MOCK=1`, the default in `app/.env`) never reaches the model. In `__DEV__`, a `not_configured` server returns `sampleAnswer()` (Via Carota, Bar Pisellino, Employees Only), marked as a sample. Use it to review the design.
- Web preview: `.claude/launch.json` config `places-web-ai` (port 8096; 8093-8095 belong to other sessions). Skip first run with `localStorage.setItem('places.onboarded','1')`. Open Ask with the sparkle button beside search ("Plan it with AI search").
- `npm run check` in `app/` before calling anything done. Update the dev board (CLAUDE.md, "Dev board") when screens change.

## Adding a tool

Add a `ToolDef` in `tools()` in planner.ts (with a schema, a description that says what the rows look like, and a `run` that validates input and returns compact lines). Add the source method to `Sources`, wire it in index.ts (service-role rpc scoped to `user.id`) and in eval/run.ts (fixture-backed), and mention it in SYSTEM's "What you have". If it returns friends' data, it needs a SQL function with the same follow and only_me rules, plus a pgTAP test.

## Adding or changing a skill (the planner's know-how)

Write the know-how as a skill, not as more system prompt. Each skill is `supabase/functions/assistant/skills/<name>/SKILL.md`, with `name` (the folder name, kebab-case) and `description` in frontmatter. The description is the "load when..." line the model sees in every ask (400 chars max). Below it goes the playbook (4000 chars max): specific, true in New York, and telling the model what to verify on the web instead of stating facts that go stale. Then:
1. `npx deno@2 run -A supabase/functions/assistant/skills/build.ts`, which regenerates `skills.gen.ts` (ASCII, import-free).
2. `npx deno@2 test --allow-read supabase/functions/assistant/` (`skills_test.ts` fails if the bundle is stale or a skill breaks the format).
3. Add a `skill:<name>` check to an eval question that should load it.
4. Deploy (including `skills.gen.ts`).

## Two paths

Every ask tries the fast path first (fast.ts). It hands off to the full planner (planner.ts) when the ask is an event, "surprise me", forecast-dependent or a big day plan, or when there are too few vouched candidates, or not enough prices or hours for what was asked. The writer can also escalate. Rules for changing it:
- Never let the fast path settle for weak picks to avoid a handoff: quality first. Tighten `sufficient()` before loosening it.
- Facts shown on a fast pick (hours, booking, price, room, known for, Pinky score) come only from `place_facts` (fresh within `FRESH_DAYS`) or the community aggregate, never from the writer.
- `place_facts` holds our own words and checked facts, never third-party ratings or review text.
- Models are env-configured: `FAST_MODEL`, `INTENT_MODEL`, `RESEARCH_MODEL`, `AI_PATH=full` to switch the fast path off. Open-model keys: `GROQ_API_KEY` etc. (llm.ts).
