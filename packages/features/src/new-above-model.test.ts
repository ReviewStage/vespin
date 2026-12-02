/**
 * new-above-model.test.ts -- a list tells the rows that moved up past others while the reader stood away from its top, and none that only shifted as rows landed or left, or moved down; and counts a row new to it, or one that joined what rises, until it lands no way at all.
 */

import assert from "node:assert/strict";
import { test } from "vitest";
import { type HeldRows, movedUp, NO_NEW_ABOVE, newAboveCounted } from "./new-above-model.js";

test("tells the rows moved up past others, not those shifted by a landing or a leaving, nor one moved down", () => {
  // "new" lands at the top and "c" leaves, which moves no row past another; "e" comes alive and moves to the top; "a" sinks to the foot.
  const moved = movedUp(["a", "b", "c", "d", "e"], ["new", "e", "b", "d", "a"]);

  assert.deepEqual([...moved], ["e"]);
});

test("reads two rows swapped as the lower one moved up, as a list read from its top moves a row only there", () => {
  assert.deepEqual([...movedUp(["a", "b", "c"], ["b", "a", "c"])], ["b"]);
});

/** The rows held as the reader left the top: "a" over "b", with nothing rising. */
const HELD: HeldRows = { keys: new Set(["a", "b"]), rising: new Set() };

// Note that the regression each row catches is a count that missed a row which came to the reader, or kept one that no longer had.
test.each([
  {
    happened: "a row new to the list lands",
    was: NO_NEW_ABOVE,
    keys: ["new", "a", "b"],
    rising: [],
    counted: ["new"],
  },
  {
    happened: "a row joins rising with its order unchanged, as a task comes into Home's Unread",
    was: NO_NEW_ABOVE,
    keys: ["a", "b"],
    rising: ["b"],
    counted: ["b"],
  },
  {
    happened: "a row counted only as it rose leaves rising, as a refused mark takes it back out",
    was: { counted: new Set(["b"]), risen: new Set(["b"]) },
    keys: ["a", "b"],
    rising: [],
    counted: [],
  },
  {
    happened: "a row counted as it rose leaves rising but has moved up past another",
    was: { counted: new Set(["b"]), risen: new Set(["b"]) },
    keys: ["b", "a"],
    rising: [],
    counted: ["b"],
  },
])("counts what came to the reader where $happened", ({ was, keys, rising, counted }) => {
  const next = newAboveCounted({ was, held: HELD, keys, shown: undefined, rising });

  assert.deepEqual([...next.counted], counted);
});

// Note that the regression this catches is a row counted for a reason of its own, as moving up, dropped from the count once it also joined rising and left it again.
test("keeps counting a row counted before it joined rising, once it leaves rising", () => {
  const movedUp = newAboveCounted({
    was: NO_NEW_ABOVE,
    held: HELD,
    keys: ["b", "a"],
    shown: undefined,
    rising: [],
  });

  const rose = newAboveCounted({
    was: movedUp,
    held: HELD,
    keys: ["a", "b"],
    shown: undefined,
    rising: ["b"],
  });

  const left = newAboveCounted({
    was: rose,
    held: HELD,
    keys: ["a", "b"],
    shown: undefined,
    rising: [],
  });

  assert.deepEqual([...left.counted], ["b"]);
});
