import assert from "node:assert/strict";
import { test } from "vitest";
import { managerDisplayName } from "./model-label.js";

const MANAGER = { title: "Release manager", model: "anthropic/claude-opus-5.6" };

test("a Manager shows its personal name alone, and its role while it has none", () => {
  assert.equal(managerDisplayName({ ...MANAGER, personalName: "Alex" }), "Alex");
  assert.equal(managerDisplayName({ ...MANAGER, personalName: null }), "Release manager");
  assert.equal(managerDisplayName(MANAGER), "Release manager");
});
