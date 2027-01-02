import assert from "node:assert/strict";
import { PRODUCT_EVENT, productEventFromWire } from "@repo/features/analytics";
import { test } from "vitest";
import { keptSizeProperties } from "./kept-size-event.js";

const sent = (...size: Parameters<typeof keptSizeProperties>) =>
  productEventFromWire({
    name: PRODUCT_EVENT.KEPT_SIZE,
    at: 1,
    properties: { ...keptSizeProperties(...size) },
  })?.properties;

test("a store that measures its files sends each on a rung, its checkpoint, and the build", () => {
  const files = {
    databaseBytes: 30_123_456,
    walBytes: 4_300_000,
    shmBytes: 32_768,
    checkpoint: { milliseconds: 17.4, outcome: "complete" },
  } as const;

  assert.deepEqual(sent({ fileBytes: 30_000_000, evictedKinds: 1, files }, "52"), {
    kept_mb: 25,
    evicted_kinds: 1,
    database_mb: 25,
    wal_kb: 4096,
    shm_kb: 32,
    checkpoint_ms: 16,
    checkpoint_outcome: "complete",
    app_build: "52",
  });
});

test("a store that measures no file sends its size and evictions alone", () => {
  assert.deepEqual(sent({ fileBytes: 0, evictedKinds: 0 }, undefined), {
    kept_mb: 0,
    evicted_kinds: 0,
  });
});
