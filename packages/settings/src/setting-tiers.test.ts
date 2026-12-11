import assert from "node:assert/strict";
import { test } from "vitest";
import { TIERED_SETTINGS } from "./setting-tiers.js";

test("no two settings the tool reaches answer to one key", () => {
  const keys = TIERED_SETTINGS.map((setting) => setting.key);

  assert.deepEqual(
    keys.filter((key, at) => keys.indexOf(key) !== at),
    [],
  );
});
