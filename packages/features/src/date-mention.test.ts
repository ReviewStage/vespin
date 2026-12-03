import assert from "node:assert/strict";
import { test } from "vitest";
import { dateOfWords } from "./date-mention.js";

test("a time spelled with a.m. reads as that time", () => {
  const now = Date.UTC(2026, 11, 3, 12);

  assert.deepEqual(dateOfWords("tomorrow 9 a.m.", now, "UTC"), { start: "2026-12-04T09:00+00:00" });
});
