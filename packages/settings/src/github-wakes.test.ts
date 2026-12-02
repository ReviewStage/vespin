import assert from "node:assert/strict";
import { test } from "vitest";
import { GITHUB_WAKE, githubWakesOffFrom, githubWakesOffWith } from "./github-wakes.js";

test("a kind turned off and back on moves only that kind, and keeps a newer build's", () => {
  const stored = '["a_newer_kind"]';
  const off = githubWakesOffWith(stored, GITHUB_WAKE.COMMENT, false);

  assert.deepEqual(githubWakesOffFrom(off), [GITHUB_WAKE.COMMENT]);
  assert.equal(githubWakesOffWith(off, GITHUB_WAKE.COMMENT, true), stored);
});
