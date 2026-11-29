import assert from "node:assert/strict";
import { test } from "vitest";
import { landedBelow } from "./new-below-model.js";

test("lines landing below the reader count; lines opened up or read in among those held, and a line gone, do not", () => {
  const seen = ["task", "a", "b", "c"];

  // Two new lines below, "b" gone.
  assert.equal(landedBelow(seen, ["task", "a", "c", "new-1", "new-2"]), 2);
  // A new line above a row that stays last, as a reply box's does.
  assert.equal(landedBelow(["a", "b", "box"], ["a", "b", "new-1", "box"]), 1);
  // A fold's calls opened, and an older page read in after the worker's task, which leads.
  assert.equal(landedBelow(seen, ["task", "old-1", "a", "a/1", "a/2", "b", "c"]), 0);
});
