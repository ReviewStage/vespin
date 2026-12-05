import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { dateOfWords, readerZone } from "./date-mention.js";

test("a time spelled with a.m. reads as that time", () => {
  const now = Date.UTC(2026, 11, 3, 12);

  assert.deepEqual(dateOfWords("tomorrow 9 a.m.", now, "UTC"), { start: "2026-12-04T09:00+00:00" });
});

test("the reader's zone follows the device into another zone", () => {
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  vi.stubEnv("TZ", "America/New_York");
  assert.equal(readerZone(), "America/New_York");

  vi.stubEnv("TZ", "Asia/Tokyo");
  assert.equal(readerZone(), "Asia/Tokyo");
});
