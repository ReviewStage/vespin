/**
 * new-above-model.test.ts -- a list tells the rows that moved up past others while the reader stood away from its top, and none that only shifted as rows landed or left, or moved down.
 */

import assert from "node:assert/strict";
import { test } from "vitest";
import { movedUp } from "./new-above-model.js";

test("tells the rows moved up past others, not those shifted by a landing or a leaving, nor one moved down", () => {
  // "new" lands at the top and "c" leaves, which moves no row past another; "e" comes alive and moves to the top; "a" sinks to the foot.
  const moved = movedUp(["a", "b", "c", "d", "e"], ["new", "e", "b", "d", "a"]);

  assert.deepEqual([...moved], ["e"]);
});

test("reads two rows swapped as the lower one moved up, as a list read from its top moves a row only there", () => {
  assert.deepEqual([...movedUp(["a", "b", "c"], ["b", "a", "c"])], ["b"]);
});
