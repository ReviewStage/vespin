/**
 * device-away-checks.test.ts -- a host's and a command listener's away timers re-arm while they beat and stamp them away once they go quiet.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  beatDevice,
  commandsAwayDue,
  hostAwayDue,
  joinCommandDevice,
  registerDevice,
} from "@repo/database/models/device-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { markMachineListening } from "@repo/database/models/machine-command-store";
import { DEVICE_LAYOUT, getTestDB, openAccounts } from "@repo/database/testing";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_ACTED, dueCheckMoved } from "./due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "./due-check-handlers.js";

// Note that the queue is stood in for: each test keeps what was armed and delivers it at its due time.
const withArmed = <A, E, R>(test: (armed: DueCheck[]) => Effect.Effect<A, E, R>) => {
  const armed: DueCheck[] = [];

  return test(armed).pipe(
    Effect.provideService(DueCheckListener, {
      heard: (check) => Effect.sync(() => void armed.push(check)),
    }),
    Effect.provide(Layer.merge(noNetwork, memorySandbox().layer)),
  );
};

// Note that the clock is shared across the suite, so each test starts on a beat and reads its times from there.
const onBeat = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  const start = Math.ceil((now + 1) / 15_000) * 15_000;
  yield* TestClock.adjust(Duration.millis(start - now));

  return start;
});

const delivered = (check: DueCheck) =>
  Effect.gen(function* () {
    yield* TestClock.adjust(Duration.millis(check.dueAt - (yield* Clock.currentTimeMillis)));

    return yield* DUE_CHECK_HANDLERS[check.kind].handle(check.id, check.dueAt);
  });

it.layer(getTestDB())("a device's away timer", (it) => {
  it.effect(
    "re-arms past a host's newer beat, stamps it away once they stop, and arms again on its return",
    () =>
      withArmed((armed) =>
        Effect.gen(function* () {
          const { owner } = yield* openAccounts;
          const id = randomUUID();
          const start = yield* onBeat;
          yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });
          const first = { kind: DUE_CHECK_KIND.HOST_AWAY, id, dueAt: start + 60_000 };
          assert.deepEqual(armed, [first]);

          yield* TestClock.adjust(Duration.seconds(30));
          yield* beatDevice(owner, id);
          assert.equal(armed.length, 1);

          assert.deepEqual(yield* delivered(first), dueCheckMoved(start + 90_000));
          assert.deepEqual(yield* delivered({ ...first, dueAt: start + 90_000 }), DUE_CHECK_ACTED);
          assert.ok(Option.isNone(yield* hostAwayDue(id)));

          yield* beatDevice(owner, id);
          assert.deepEqual(armed[1], { ...first, dueAt: start + 150_000 });
        }),
      ),
  );

  it.effect(
    "re-arms past a newer listen and stamps a command listener away 45 seconds after the last",
    () =>
      withArmed((armed) =>
        Effect.gen(function* () {
          const { owner } = yield* openAccounts;
          const deviceId = randomUUID();
          const start = yield* onBeat;

          yield* joinCommandDevice(owner, {
            deviceId,
            name: "Studio",
            platform: DEVICE_PLATFORM.DARWIN,
            arch: DEVICE_ARCH.ARM64,
            settings: { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [] },
          });

          yield* markMachineListening(owner, deviceId);
          yield* TestClock.adjust(Duration.seconds(30));
          yield* markMachineListening(owner, deviceId);
          const first = { kind: DUE_CHECK_KIND.COMMANDS_AWAY, id: deviceId, dueAt: start + 45_000 };
          assert.deepEqual(armed, [first]);

          assert.deepEqual(yield* delivered(first), dueCheckMoved(start + 75_000));
          assert.deepEqual(yield* delivered({ ...first, dueAt: start + 75_000 }), DUE_CHECK_ACTED);
          assert.ok(Option.isNone(yield* commandsAwayDue(deviceId)));
        }),
      ),
  );

  it.effect("arms a registered host's first listen, though no away stamp stood to clear", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const id = randomUUID();
        const start = yield* onBeat;
        yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });
        yield* markMachineListening(owner, id);
        yield* markMachineListening(owner, id);

        assert.deepEqual(
          armed.filter((check) => check.kind === DUE_CHECK_KIND.COMMANDS_AWAY),
          [{ kind: DUE_CHECK_KIND.COMMANDS_AWAY, id, dueAt: start + 45_000 }],
        );
      }),
    ),
  );
});
