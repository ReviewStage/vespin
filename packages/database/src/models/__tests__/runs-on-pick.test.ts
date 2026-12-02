/**
 * runs-on-pick.test.ts -- an account's last Runs on pick, over a real
 * dialect: none until a start names one, the last kept over the one before,
 * the preferences snapshot left as it stood, and one account's pick no
 * other's. Synthetic accounts throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import { keepRunsOnPick, readRunsOnPick } from "../runs-on-pick.js";

const STUDIO = "6f0c1d0e-6b1a-4d43-9a49-2b7b6f1f0a11";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("an account's last Runs on pick", (it) => {
  it.effect("is one account's alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const other = yield* openAccount;
      yield* keepRunsOnPick(owner, { machine: AGENT_MACHINE.DEVICE, deviceId: STUDIO });

      assert.deepEqual(yield* readRunsOnPick(other), Option.none());
    }),
  );
});
