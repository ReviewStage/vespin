/**
 * mac-app-icon.test.ts -- an app's icon for a reader off the Mac, over a real dialect: asked of the account's own Mac where nothing fresh is kept, and answered from what is kept otherwise.
 *
 * A miss with a Mac of the account listening queues one command for the
 * one app, which the Mac's answer settles, and the icon it drew is answered
 * and kept; a read of the same app then answers it without asking any Mac.
 * A miss with no Mac listening queues nothing and answers no icon.
 * Synthetic accounts and icons throughout.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  claimMachineCommands,
  machineCommandsWaiting,
  markMachineListening,
  settleMachineCommand,
} from "@repo/database/models/machine-command-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { macAppIconFor } from "./mac-app-icon.js";

const XCODE = "com.apple.dt.Xcode";

const ICON = "iVBORw0KGgoAAAANSUhEUg==";

const ICON_KINDS = [MACHINE_COMMAND_KIND.APP_ICON];

const account = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
  });

/** Waits until an icon's command waits for the account's Macs. */
const untilQueued = (userId: string) =>
  Effect.gen(function* () {
    while (!(yield* machineCommandsWaiting(userId, new Date(0), ICON_KINDS)))
      yield* Effect.yieldNow;
  });

it.layer(getTestDB())("an app's icon for a reader off the Mac", (it) => {
  it.effect(
    "a miss asks the account's Mac for the one app and keeps its icon, and a hit asks no Mac",
    () =>
      Effect.gen(function* () {
        yield* account("user-icon");
        yield* markMachineListening("user-icon");

        const read = yield* Effect.forkChild(macAppIconFor("user-icon", XCODE));
        yield* untilQueued("user-icon");

        const [asked] = yield* claimMachineCommands("user-icon", new Date(0), ICON_KINDS);
        assert.deepEqual(asked === undefined ? undefined : { ...asked, id: "" }, {
          id: "",
          kind: MACHINE_COMMAND_KIND.APP_ICON,
          app: XCODE,
          timeoutSeconds: 10,
        });

        yield* settleMachineCommand("user-icon", asked?.id ?? "", { appIcon: { iconPng: ICON } });
        yield* TestClock.adjust("1 second");
        assert.deepEqual(yield* Fiber.join(read), { iconPng: ICON });

        assert.deepEqual(yield* macAppIconFor("user-icon", XCODE), { iconPng: ICON });
        assert.equal(yield* machineCommandsWaiting("user-icon", new Date(0), ICON_KINDS), false);
      }),
  );

  it.effect("a miss with no Mac of the account listening queues nothing and answers no icon", () =>
    Effect.gen(function* () {
      yield* account("user-no-mac");

      assert.deepEqual(yield* macAppIconFor("user-no-mac", XCODE), {});
      assert.equal(yield* machineCommandsWaiting("user-no-mac", new Date(0), ICON_KINDS), false);
    }),
  );
});
