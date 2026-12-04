/**
 * device-away-late-catch.test.ts -- the sweep's away stamps answer when each device was last seen, for its late-catch count.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { Clock, Effect } from "effect";
import { TestClock } from "effect/testing";
import { DEVICE_LAYOUT, getTestDB, openAccounts } from "../../testing/index.js";
import {
  hostsOverdueAway,
  joinCommandDevice,
  markAwayDevices,
  markCommandsAwayDevices,
  registerDevice,
} from "../device-store.js";
import { takeAbsentHolds } from "../held-push-store.js";
import { markMachineListening } from "../machine-command-store.js";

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

  it.effect("answer each command listener's own last listen", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;

      const listening = (name: string) =>
        Effect.gen(function* () {
          const deviceId = randomUUID();

          yield* joinCommandDevice(owner, {
            deviceId,
            name,
            platform: DEVICE_PLATFORM.DARWIN,
            arch: DEVICE_ARCH.ARM64,
            settings: { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [] },
          });
          yield* markMachineListening(owner, deviceId);
        });

      yield* listening("Studio");
      yield* TestClock.adjust("1 minute");
      yield* listening("Air");

      const marked = yield* markCommandsAwayDevices(10 * 60_000, 45_000);
      assert.deepEqual(
        marked.map((seen) => seen.getTime()).sort((a, b) => a - b),
        [0, 60_000],
      );
    }),
  );
});
