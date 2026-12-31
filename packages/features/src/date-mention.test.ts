import assert from "node:assert/strict";
import { test } from "vitest";
import { dateChipText, dateOfWords, dateWhole } from "./date-mention.js";

test("a time spelled with a.m. reads as that time", () => {
  const now = Date.UTC(2026, 11, 3, 12);

  assert.deepEqual(dateOfWords("tomorrow 9 a.m.", now, "UTC"), { start: "2026-12-04T09:00+00:00" });
});

test("one moment reads in each zone and wording asked of it", () => {
  const now = Date.UTC(2026, 11, 3, 12);
  const span = { start: "2026-12-10T20:00+00:00" };
  const plain = (words: string) => words.replace(/\s/gu, " ");

  for (const _round of [1, 2]) {
    assert.equal(plain(dateChipText(span, now, "UTC")), "Dec 10 8:00 PM");
    assert.equal(plain(dateChipText(span, now, "America/New_York")), "Dec 10 3:00 PM");
    assert.equal(
      plain(dateWhole(span, "America/New_York")),
      "Thursday, December 10, 2026 at 3:00 PM EST",
    );
  }
});
