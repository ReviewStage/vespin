import assert from "node:assert/strict";
import { test } from "vitest";
import { threadRuns } from "./thread-group-model.js";

const MINUTE = 60_000;

const comment = (id: string, login: string, at: number) => ({
  id,
  writer: { name: login, agent: false },
  at,
});

test("a GitHub thread runs one login's comments together within the shared ten minutes", () => {
  const thread = [
    comment("a", "octocat", 0),
    comment("b", "octocat", 7 * MINUTE),
    comment("c", "hubot", 8 * MINUTE),
    comment("d", "hubot", 19 * MINUTE),
  ];

  assert.deepEqual(
    threadRuns(thread).map((run) => run.map(({ id }) => id)),
    [["a", "b"], ["c"], ["d"]],
  );
});
