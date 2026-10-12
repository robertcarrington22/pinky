// npx deno@2 test --allow-read supabase/functions/assistant/
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";

import { parseSkill, readSkills, render } from "./skills/build.ts";
import { SKILLS } from "./skills.gen.ts";
import { skillIndex, SYSTEM } from "./planner.ts";

Deno.test("skills.gen.ts is up to date with skills/*/SKILL.md", async () => {
  const fresh = render(await readSkills(new URL("./skills/", import.meta.url)));
  const current = await Deno.readTextFile(new URL("./skills.gen.ts", import.meta.url));
  assertEquals(current.replace(/\r\n/g, "\n"), fresh, "run: npx deno@2 run -A supabase/functions/assistant/skills/build.ts");
});

Deno.test("every skill is in the system prompt's index, by name and when to use it", () => {
  assert(SKILLS.length >= 10);
  for (const s of SKILLS) {
    assert(SYSTEM.includes(`- ${s.name}: ${s.description}`), s.name);
    assert(s.description.length <= 400);
  }
  assertEquals(skillIndex().split("\n").length, SKILLS.length);
});

Deno.test("generated module is ASCII so deploys copy it byte for byte", async () => {
  const text = await Deno.readTextFile(new URL("./skills.gen.ts", import.meta.url));
  assert([...text].every((c) => c.charCodeAt(0) < 128));
});

Deno.test("SKILL.md format is enforced", () => {
  assertThrows(() => parseSkill("x", "no frontmatter"));
  assertThrows(() => parseSkill("date-night", "---\nname: other\ndescription: d\n---\nbody"));
  assertEquals(parseSkill("date-night", "---\nname: date-night\ndescription: When on a date.\n---\n\n# Body\n").body, "# Body");
});
