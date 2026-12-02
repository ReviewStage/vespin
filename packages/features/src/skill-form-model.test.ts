/**
 * skill-form-model.test.ts -- Create skill's Instructions: a SKILL.md pasted into the empty field fills the form from its frontmatter, and the same words arriving into words already there stay typed. Synthetic words.
 */

import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_SKILL_FORM } from "./skill-form.js";
import { INSTRUCTIONS_CHANGE, instructionsChange } from "./skill-form-model.js";

const SKILL_FILE =
  "---\nname: commit-style\ndescription: Write commit messages the team's way.\n---\nUse the imperative.";

test("a SKILL.md pasted into empty Instructions fills the form from its frontmatter", () => {
  const change = instructionsChange(EMPTY_SKILL_FORM, "", SKILL_FILE);

  assert.deepEqual(
    change.kind === INSTRUCTIONS_CHANGE.SKILL_FILE
      ? { name: change.form.name, description: change.form.description }
      : change,
    { name: "commit-style", description: "Write commit messages the team's way." },
  );
});

test("words arriving into Instructions that already hold words stay typed", () => {
  const change = instructionsChange(EMPTY_SKILL_FORM, "---\nname: commit", SKILL_FILE);

  assert.equal(change.kind, INSTRUCTIONS_CHANGE.TYPED);
});
