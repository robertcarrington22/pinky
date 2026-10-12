// Two or more eval runs side by side: for each ask, which path answered, the picks, the reply,
// checks passed, time and cost. For choosing the fast path's writer on "would I go?", speed
// and price together.
//
//   npx deno@2 run -A supabase/functions/assistant/eval/compare.ts results/A.json results/B.json [results/C.json]
// Writes results/compare-<time>.md.

type Pick = { name: string; why: string; slot?: string; hours?: string; cost_pp?: number | null };
type Run = {
  label: string;
  rows: { q: { id: string; ask: string }; o: { path: string; handoff: string; answer: { reply: string; picks: Pick[] } | null; failure: string }; checks: { ok: boolean }[]; seconds: number; cost: number }[];
};

const files = Deno.args.filter((a) => a.endsWith(".json"));
if (files.length < 2) {
  console.error("Give two or more results/*.json files.");
  Deno.exit(1);
}
const runs: Run[] = await Promise.all(files.map(async (f) => JSON.parse(await Deno.readTextFile(f)) as Run));
const ids = [...new Set(runs.flatMap((r) => r.rows.map((x) => x.q.id)))];
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
const cell = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ");

const md = [
  `# Ask Pinky: ${runs.map((r) => r.label).join(" vs ")}`,
  "",
  "| Run | Checks | Answered fast | Cost per ask | Median time |",
  "|---|---|---|---|---|",
  ...runs.map((r) => {
    const checks = r.rows.flatMap((x) => x.checks);
    const fast = r.rows.filter((x) => x.o.path === "fast").length;
    return `| ${r.label} | ${checks.filter((c) => c.ok).length}/${checks.length} | ${fast}/${r.rows.length} | $${(r.rows.reduce((t, x) => t + x.cost, 0) / Math.max(1, r.rows.length)).toFixed(3)} | ${median(r.rows.map((x) => x.seconds))}s |`;
  }),
  "",
  ...ids.flatMap((id) => {
    const ask = runs.flatMap((r) => r.rows).find((x) => x.q.id === id)?.q.ask ?? id;
    return [
      `## ${id}: “${ask}”`,
      "",
      `| | ${runs.map((r) => r.label).join(" | ")} |`,
      `|---|${runs.map(() => "---").join("|")}|`,
      `| Path | ${runs.map((r) => { const x = r.rows.find((y) => y.q.id === id); return x ? `${x.o.path}${x.o.handoff ? ` (${cell(x.o.handoff)})` : ""}` : "-"; }).join(" | ")} |`,
      `| Picks | ${runs.map((r) => { const x = r.rows.find((y) => y.q.id === id); return x?.o.answer ? x.o.answer.picks.map((p) => `**${cell(p.name)}**: ${cell(p.why)}`).join("<br>") : cell(x?.o.failure ?? "-"); }).join(" | ")} |`,
      `| Reply | ${runs.map((r) => cell(r.rows.find((y) => y.q.id === id)?.o.answer?.reply ?? "")).join(" | ")} |`,
      `| Checks | ${runs.map((r) => { const x = r.rows.find((y) => y.q.id === id); return x ? `${x.checks.filter((c) => c.ok).length}/${x.checks.length}` : "-"; }).join(" | ")} |`,
      `| Time, cost | ${runs.map((r) => { const x = r.rows.find((y) => y.q.id === id); return x ? `${x.seconds}s, $${x.cost.toFixed(3)}` : "-"; }).join(" | ")} |`,
      `| Would I go? | ${runs.map(() => "").join(" | ")} |`,
      "",
    ];
  }),
].join("\n");
const out = new URL(`results/compare-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.md`, new URL(".", import.meta.url));
await Deno.writeTextFile(out, md);
console.log(`Wrote ${out.pathname}`);
