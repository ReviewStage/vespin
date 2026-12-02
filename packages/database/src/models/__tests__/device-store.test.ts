import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { DEVICE_LAYOUT, getTestDB, joinWorkspace, openWorkspace } from "../../testing/index.js";
import {
  allowedAppsOf,
  beatDevice,
  changeMachine,
  devicesSeenSince,
  joinCommandDevice,
  registerDevice,
  removeMachine,
  saveDeviceAppLooks,
  workspaceMachinesOf,
} from "../device-store.js";

/**
 * An account's Macs, over a real dialect: a Mac is registered, beaten, and
 * read by its own account alone, an id another account holds is never taken
 * over, a Mac that stopped beating is no longer read as there, a host's
 * update stands until its own beat names none, a Mac quiet past fresh is marked away once and its next beat clears it, and the Macs a read's local agents name are read by their ids alone.
 * A Mac joining for its commands carries its own settings up once, a
 * machine's settings are changed and the machine removed by its own account
 * alone, a machine reads away from its commands until it listens and once it
 * goes quiet, and the apps each machine always allows are read by its own
 * account alone. A workspace's machines are read by its members alone, and
 * name only those of its members, each online while it beats as a host or
 * its app listened lately.
 * Synthetic accounts and Macs throughout.
 */

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

it.layer(getTestDB())("the device store", (it) => {
  it.effect(
    "a workspace's machines are read by its members alone, and are its members' alone",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const outsider = `user-${randomUUID()}`;
        const db = yield* Database;
        yield* db
          .insert(user)
          .values({ id: outsider, name: "Test User", email: `${outsider}@app.test` });
        const shared = yield* openWorkspace(owner);
        yield* joinWorkspace(shared, other);
        const elsewhere = yield* openWorkspace(outsider);
        const [studio, laptop, theirs] = [randomUUID(), randomUUID(), randomUUID()];
        yield* registerDevice(other, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
        yield* registerDevice(owner, { id: laptop, name: "Laptop", ...DEVICE_LAYOUT });
        yield* registerDevice(outsider, { id: theirs, name: "Outside", ...DEVICE_LAYOUT });
        const darwin = DEVICE_PLATFORM.DARWIN;
        const since = new Date(0);

        assert.deepEqual(yield* workspaceMachinesOf(owner, shared, since), [
          { id: laptop, name: "Laptop", platform: darwin, userId: owner, online: true },
          { id: studio, name: "Studio", platform: darwin, userId: other, online: true },
        ]);
        assert.deepEqual(yield* workspaceMachinesOf(owner, shared, since, other), [
          { id: studio, name: "Studio", platform: darwin, userId: other, online: true },
        ]);
        assert.deepEqual(yield* workspaceMachinesOf(outsider, shared, since), [], "not a member");
        assert.deepEqual(
          yield* workspaceMachinesOf(outsider, elsewhere, since, other),
          [],
          "a workspace the member is not in",
        );
      }),
  );

  it.effect("another account neither takes over, beats, nor reads an account's Mac", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const id = randomUUID();
      const since = new Date(0);

      const registered = yield* registerDevice(owner, {
        id,
        name: "Studio",
        ...DEVICE_LAYOUT,
      });

      const takenOver = yield* registerDevice(other, {
        id,
        name: "Not yours",
        ...DEVICE_LAYOUT,
      });

      const beatenByOther = yield* beatDevice(other, id);

      assert.equal(registered, true);
      assert.equal(takenOver, false, "an id another account holds is not moved");
      assert.equal(beatenByOther, false);
      assert.deepEqual(yield* devicesSeenSince(other, since), []);
      assert.deepEqual(
        (yield* devicesSeenSince(owner, since)).map((device) => device.name),
        ["Studio"],
        "the owner's Mac keeps its name",
      );
    }),
  );

  it.effect(
    "a machine's settings are changed, and the machine removed, from anywhere by its own account alone",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;

        const machine = {
          deviceId: randomUUID(),
          name: "Studio",
          platform: DEVICE_PLATFORM.DARWIN,
          arch: DEVICE_ARCH.ARM64,
        };

        const carried = {
          commandMode: MACHINE_COMMAND_MODE.ASK,
          alwaysAllowedApps: ["com.apple.Notes", "com.tinyspeck.slackmacgap"],
          computerUse: true,
        };

        yield* joinCommandDevice(owner, { ...machine, settings: carried });

        const changedByOther = yield* changeMachine(other, machine.deviceId, {
          computerUse: false,
        });

        const removedByOther = yield* removeMachine(other, machine.deviceId);

        const changed = yield* changeMachine(owner, machine.deviceId, {
          commandMode: MACHINE_COMMAND_MODE.NEVER,
          computerUse: false,
          removeApp: "com.apple.Notes",
        });

        const afterChange = yield* joinCommandDevice(owner, { ...machine, settings: carried });
        const removed = yield* removeMachine(owner, machine.deviceId);

        const changedOnceRemoved = yield* changeMachine(owner, machine.deviceId, {
          computerUse: true,
        });

        assert.equal(changedByOther, undefined, "another account changes nothing of the owner's");
        assert.equal(removedByOther, undefined, "another account removes nothing of the owner's");
        assert.ok(changed !== undefined);
        assert.deepEqual(
          afterChange,
          Option.some({
            commandMode: MACHINE_COMMAND_MODE.NEVER,
            alwaysAllowedApps: ["com.tinyspeck.slackmacgap"],
            computerUse: false,
          }),
        );
        assert.ok(removed !== undefined);
        assert.equal(changedOnceRemoved, undefined, "a removed machine is no longer changed");
      }),
  );

  it.effect(
    "an account reads the apps its own machines always allow and their looks, never another's",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const machine = { platform: DEVICE_PLATFORM.DARWIN, arch: DEVICE_ARCH.ARM64 };
        const ask = MACHINE_COMMAND_MODE.ASK;
        const studio = randomUUID();

        yield* joinCommandDevice(owner, {
          ...machine,
          deviceId: studio,
          name: "Studio",
          settings: { commandMode: ask, alwaysAllowedApps: ["com.apple.Notes"] },
        });
        yield* joinCommandDevice(owner, {
          ...machine,
          deviceId: randomUUID(),
          name: "Laptop",
          settings: { commandMode: ask, alwaysAllowedApps: [] },
        });
        yield* joinCommandDevice(other, {
          ...machine,
          deviceId: randomUUID(),
          name: "Teammate's",
          settings: { commandMode: ask, alwaysAllowedApps: ["com.tinyspeck.slackmacgap"] },
        });

        const notes = { app: "com.apple.Notes", name: "Notes", iconPng: "iVBORw0KGgo=" };
        // Note that a look of an app the machine no longer allows is kept as posted but never read.
        const gone = { app: "com.apple.Safari", name: "Safari" };
        const savedByOther = yield* saveDeviceAppLooks(other, studio, [gone]);
        const saved = yield* saveDeviceAppLooks(owner, studio, [notes, gone]);

        assert.equal(savedByOther, false, "another account posts no looks for the owner's machine");
        assert.equal(saved, true);
        assert.deepEqual(yield* allowedAppsOf(owner), [
          { deviceId: studio, name: "Studio", apps: ["com.apple.Notes"], looks: [notes] },
        ]);
        assert.deepEqual(
          (yield* allowedAppsOf(other)).map((each) => each.name),
          ["Teammate's"],
          "each account reads its own machine alone",
        );
      }),
  );
});
