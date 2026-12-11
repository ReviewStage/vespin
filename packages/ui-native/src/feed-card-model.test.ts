import assert from "node:assert/strict";
import { test } from "vitest";
import { rowsHoldingField } from "./feed-card-model.js";

const row = (key: string) => ({ key });

const DRAWN = [row("needs-you"), row("a"), row("b"), row("new"), row("c")];

test("a card whose field holds the keyboard stays in its place when the feed drops it", () => {
  const next = [row("needs-you"), row("a"), row("new"), row("c")];

  assert.deepEqual(
    rowsHoldingField(DRAWN, next, "b").map(({ key }) => key),
    ["needs-you", "a", "b", "new", "c"],
  );
});

test("the card goes once its field lets the keyboard go", () => {
  const next = [row("needs-you"), row("a"), row("new"), row("c")];

  assert.deepEqual(
    rowsHoldingField(DRAWN, next, undefined).map(({ key }) => key),
    ["needs-you", "a", "new", "c"],
  );
});

test("the feed keeps its order while a card's field holds the keyboard, and new cards land in place", () => {
  const next = [row("needs-you"), row("c"), row("a"), row("d"), row("b"), row("new")];

  assert.deepEqual(
    rowsHoldingField(DRAWN, next, "b").map(({ key }) => key),
    ["needs-you", "a", "d", "b", "new", "c"],
  );
});
