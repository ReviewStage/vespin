/**
 * device-away-late-catch.test.ts -- the sweep's away stamps answer when each device was last seen, for its late-catch count.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { DEVICE_LAYOUT, getTestDB, openAccounts } from "../../testing/index.js";
import { markAwayDevices, registerDevice } from "../device-store.js";
import { takeAbsentHolds } from "../held-push-store.js";

it.layer(getTestDB())("the sweep's away stamps", (it) => {
  it.effect("answer the last beat of each device they mark, once", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      yield* registerDevice(owner, { id: randomUUID(), name: "Studio", ...DEVICE_LAYOUT });
      const later = Date.now() + 10 * 60_000;

      const marked = yield* markAwayDevices(later, 60_000);
      assert.equal(marked.length, 1);
      assert.ok(marked[0]!.getTime() < later - 60_000);
      assert.deepEqual(yield* markAwayDevices(later, 60_000), []);
      assert.deepEqual(yield* takeAbsentHolds(new Date(later), 10), []);
    }),
  );
});
