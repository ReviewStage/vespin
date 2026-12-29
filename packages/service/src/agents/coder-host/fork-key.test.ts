import assert from "node:assert/strict";
import { test } from "vitest";
import { FORK_KEY } from "./fork-key.js";

test("a reply shares its thread's key, and a message that starts a thread has its own", () => {
  const root = { id: "root", threadRoot: null };

  assert.equal(FORK_KEY.thread({ id: "reply", threadRoot: "root" }), FORK_KEY.thread(root));
  assert.notEqual(FORK_KEY.thread({ id: "other", threadRoot: null }), FORK_KEY.thread(root));
});

test("a repository's key is the same however GitHub cases its name, and a pull request's differs from a branch's", () => {
  assert.equal(FORK_KEY.pullRequest("Acme/Web", 7), FORK_KEY.pullRequest("acme/web", 7));
  assert.equal(FORK_KEY.branch("Acme/Web", "main"), FORK_KEY.branch("acme/web", "main"));
  assert.notEqual(FORK_KEY.pullRequest("acme/web", 7), FORK_KEY.branch("acme/web", "7"));
});
