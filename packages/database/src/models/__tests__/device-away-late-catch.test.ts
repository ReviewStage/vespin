import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Clock, Effect } from "effect";
import { DEVICE_LAYOUT, getTestDB, openAccounts } from "../../testing/index.js";
import { hostsOverdueAway, markAwayDevices, registerDevice } from "../device-store.js";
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

  it.effect("leave no host for the away timers' overdue read once stamped", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const id = randomUUID();
      yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });
      const later = (yield* Clock.currentTimeMillis) + 10 * 60_000;

      const overdue = yield* hostsOverdueAway(later - 60_000, 100);
      assert.ok(overdue.some((host) => host.id === id));
      yield* markAwayDevices(later, 60_000);
      assert.ok((yield* hostsOverdueAway(later - 60_000, 100)).every((host) => host.id !== id));
    }),
  );
});
