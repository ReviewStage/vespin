import assert from "node:assert/strict";
import { test } from "vitest";
import { skillFileOfForm, skillFormOf } from "./skill-form.js";

/**
 * A skill's `SKILL.md` read into Create skill's form and written back:
 * a description longer than any convention's bound, as skills installed
 * before the form could carry, comes through whole. Synthetic words.
 */

test("a long description reads into the form and writes back whole", () => {
  const description = "Say why. ".repeat(200).trim();
  const form = skillFormOf(`---\nname: notes\ndescription: ${description}\n---\n\nWrite notes.`);

  assert.equal(form.description, description);
  assert.match(skillFileOfForm(form), new RegExp(`description: "${description}"`, "u"));
});
