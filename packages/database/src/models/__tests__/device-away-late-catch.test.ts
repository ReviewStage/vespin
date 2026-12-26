import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Clock, Effect } from "effect";
import { DEVICE_LAYOUT, getTestDB, openAccounts } from "../../testing/index.js";
import { hostsOverdueAway, markHostAway, registerDevice } from "../device-store.js";

it.layer(getTestDB())("a host's away stamp", (it) => {
  it.effect("is written once and leaves no host for the away timers' overdue read", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const id = randomUUID();
      yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });
      const later = (yield* Clock.currentTimeMillis) + 10 * 60_000;

      const overdue = yield* hostsOverdueAway(later - 60_000, 100);
      assert.ok(overdue.some((host) => host.id === id));
      assert.equal(yield* markHostAway(id, later, 60_000), true);
      assert.equal(yield* markHostAway(id, later, 60_000), false);
      assert.ok((yield* hostsOverdueAway(later - 60_000, 100)).every((host) => host.id !== id));
    }),
  );
});
