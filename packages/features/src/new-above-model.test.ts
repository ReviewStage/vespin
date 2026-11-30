/**
 * new-above-model.test.ts -- a feed counts the entries that came to stand above the one the reader holds: a new one and one moved up past them, kept across changes, and none for an entry that moved below or was there already.
 */

import assert from "node:assert/strict";
import { test } from "vitest";
import { landedAbove } from "./new-above-model.js";

test("counts what came to stand above the held entry, new or moved up, across changes, and lets an entry gone from the feed go", () => {
  // The reader holds "c"; "new" lands first and "e" moves up past them, while "b" moves below them.
  const first = landedAbove(
    new Set(),
    ["a", "b", "c", "d", "e"],
    ["new", "e", "a", "c", "b", "d"],
    "c",
  );

  assert.deepEqual([...first].toSorted(), ["e", "new"]);

  // Another lands, and "new" leaves the feed.
  const second = landedAbove(
    first,
    ["new", "e", "a", "c", "b", "d"],
    ["later", "e", "a", "c", "b", "d"],
    "c",
  );

  assert.deepEqual([...second].toSorted(), ["e", "later"]);
});
