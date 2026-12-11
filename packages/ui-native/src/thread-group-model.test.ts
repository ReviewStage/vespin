import assert from "node:assert/strict";
import { test } from "vitest";
import { newestRuns, threadRuns } from "./thread-group-model.js";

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

test("a reply drawn after a newer one from the same writer opens its own run", () => {
  const thread = [comment("a", "octocat", 60 * MINUTE), comment("b", "octocat", 0)];

  assert.deepEqual(
    threadRuns(thread).map((run) => run.map(({ id }) => id)),
    [["a"], ["b"]],
  );
});

test("a run breaks before each message named as leading one", () => {
  const thread = [
    comment("a", "octocat", 0),
    comment("b", "octocat", MINUTE),
    comment("c", "octocat", 2 * MINUTE),
    comment("d", "octocat", 3 * MINUTE),
  ];

  assert.deepEqual(
    threadRuns(thread, undefined, ["b", "d"]).map((run) => run.map(({ id }) => id)),
    [["a"], ["b", "c"], ["d"]],
  );
});

test("the first runs drawn reach back to the run holding the message a card opens on", () => {
  const runs = [
    [comment("a", "octocat", 0)],
    [comment("b", "hubot", 0)],
    [comment("c", "octocat", 0)],
  ];

  assert.deepEqual(
    newestRuns(runs, 1, "a").map((run) => run.map(({ id }) => id)),
    [["a"], ["b"], ["c"]],
  );
});
