import { expect, it } from "vitest";
import { INSTALLED_SKILL_SCOPE } from "./installed-skill-wire.js";
import { startingScope } from "./skill-form-model.js";

it("a new skill starts shared with the workspace, and on you alone in a personal one", () => {
  expect(startingScope({})).toBe(INSTALLED_SKILL_SCOPE.WORKSPACE);
  expect(startingScope({ personal: true })).toBe(INSTALLED_SKILL_SCOPE.PERSONAL);
});
