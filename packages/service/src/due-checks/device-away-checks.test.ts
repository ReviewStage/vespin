import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  beatDevice,
  hostAwayDue,
  joinCommandDevice,
  registerDevice,
  removeMachine,
} from "@repo/database/models/device-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { enrollOwnDevice } from "@repo/database/models/host-store";
import { markMachineListening } from "@repo/database/models/machine-command-store";
import {
  DEVICE_LAYOUT,
  deviceDb,
  getTestDB,
  machineGoesQuiet,
  openAccounts,
} from "@repo/database/testing";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_ACTED, dueCheckMoved } from "./due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "./due-check-handlers.js";

const withArmed = <A, E, R>(test: (armed: DueCheck[]) => Effect.Effect<A, E, R>) => {
  const armed: DueCheck[] = [];

  return test(armed).pipe(
    Effect.provideService(DueCheckListener, {
      heard: (check) => Effect.sync(() => void armed.push(check)),
    }),
    Effect.provide(Layer.merge(noNetwork, memorySandbox().layer)),
  );
};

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
          yield* beatDevice(yield* deviceDb(owner, id));
          assert.equal(armed.length, 1);

          assert.deepEqual(yield* delivered(first), dueCheckMoved(start + 90_000));
          assert.deepEqual(yield* delivered({ ...first, dueAt: start + 90_000 }), DUE_CHECK_ACTED);
          assert.ok(Option.isNone(yield* hostAwayDue(id)));

          yield* beatDevice(yield* deviceDb(owner, id));
          assert.deepEqual(armed[1], { ...first, dueAt: start + 150_000 });
        }),
      ),
  );

  it.effect("arms nothing for a host registered again while online, or by another member", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const id = randomUUID();
        const start = yield* onBeat;
        const studio = { id, name: "Studio", ...DEVICE_LAYOUT };
        assert.equal(yield* registerDevice(owner, studio), true);

        yield* TestClock.adjust(Duration.seconds(30));
        assert.equal(yield* registerDevice(owner, studio), true);
        const seen = yield* hostAwayDue(id);
        assert.deepEqual(seen, Option.some(new Date(start + 30_000)));

        yield* TestClock.adjust(Duration.seconds(15));
        assert.equal(yield* registerDevice(other, studio), false);
        assert.deepEqual(yield* hostAwayDue(id), seen);

        const first = { kind: DUE_CHECK_KIND.HOST_AWAY, id, dueAt: start + 60_000 };
        assert.deepEqual(armed, [first]);

        yield* delivered(first);
        assert.deepEqual(yield* delivered({ ...first, dueAt: start + 90_000 }), DUE_CHECK_ACTED);
        yield* registerDevice(owner, studio);
        assert.deepEqual(armed, [first, { ...first, dueAt: start + 150_000 }]);
      }),
    ),
  );

  const command = (deviceId: string) => ({
    deviceId,
    name: "Studio",
    platform: DEVICE_PLATFORM.DARWIN,
    arch: DEVICE_ARCH.ARM64,
    settings: { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [] },
  });

  it.effect("arms a machine that joined for commands once it registers as a host", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const id = randomUUID();
        const start = yield* onBeat;
        yield* joinCommandDevice(yield* memberDb(owner), command(id));
        yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });

        assert.deepEqual(armed, [{ kind: DUE_CHECK_KIND.HOST_AWAY, id, dueAt: start + 60_000 }]);
      }),
    ),
  );

  const key = (id: string) => ({
    id,
    version: "1.0.0",
    secretHash: randomUUID(),
    machineId: randomUUID(),
    model: "Mac",
  });

  const machine = {
    name: "Studio",
    platform: DEVICE_PLATFORM.DARWIN,
    arch: DEVICE_ARCH.ARM64,
  };

  it.effect.each([
    [
      "its key alone",
      (owner: string, id: string) =>
        Effect.flatMap(memberDb(owner), (db) => enrollOwnDevice(db, key(id))),
    ],
    [
      "its machine",
      (owner: string, id: string) =>
        Effect.flatMap(memberDb(owner), (db) => enrollOwnDevice(db, { ...key(id), machine })),
    ],
    [
      "its commands",
      (owner: string, id: string) =>
        Effect.flatMap(memberDb(owner), (db) => joinCommandDevice(db, command(id))),
    ],
  ] as const)("arms a removed host that comes back with %s", ([, comeBack]) =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const id = randomUUID();
        const start = yield* onBeat;
        const studio = { id, name: "Studio", ...DEVICE_LAYOUT };
        yield* registerDevice(owner, studio);
        yield* removeMachine(yield* memberDb(owner), id);
        yield* delivered({ kind: DUE_CHECK_KIND.HOST_AWAY, id, dueAt: start + 60_000 });
        yield* comeBack(owner, id);
        yield* registerDevice(owner, studio);

        assert.deepEqual(
          armed.map((check) => check.dueAt),
          [start + 60_000, start + 120_000],
        );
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

          yield* joinCommandDevice(yield* memberDb(owner), command(deviceId));

          yield* markMachineListening(yield* memberDb(owner), deviceId);
          yield* TestClock.adjust(Duration.seconds(30));
          yield* markMachineListening(yield* memberDb(owner), deviceId);
          const first = { kind: DUE_CHECK_KIND.COMMANDS_AWAY, id: deviceId, dueAt: start + 45_000 };
          assert.deepEqual(armed, [first]);

          assert.deepEqual(yield* delivered(first), dueCheckMoved(start + 75_000));
          const { overdue } = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.COMMANDS_AWAY];

          const goneQuiet = Effect.map(overdue(start + 75_000, 0, 1_000), (items) =>
            items.some((item) => item.id === deviceId),
          );

          assert.equal(yield* goneQuiet, false, "still listening");

          yield* machineGoesQuiet(deviceId);
          assert.equal(yield* goneQuiet, true, "quiet, and not stamped away");
          assert.deepEqual(yield* delivered({ ...first, dueAt: start + 75_000 }), DUE_CHECK_ACTED);
          assert.equal(yield* goneQuiet, false, "stamped away");

          yield* markMachineListening(yield* memberDb(owner), deviceId);
          assert.deepEqual(armed[1], { ...first, dueAt: start + 120_000 }, "back again");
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
        yield* markMachineListening(yield* memberDb(owner), id);
        yield* markMachineListening(yield* memberDb(owner), id);

        assert.deepEqual(
          armed.filter((check) => check.kind === DUE_CHECK_KIND.COMMANDS_AWAY),
          [{ kind: DUE_CHECK_KIND.COMMANDS_AWAY, id, dueAt: start + 45_000 }],
        );
      }),
    ),
  );
});
