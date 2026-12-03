/**
 * device-login-limit-store.test.ts -- a machine's own login's usage limit, read until its reset, and by its account alone.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { DEVICE_LAYOUT, getTestDB, openAccounts } from "../../testing/index.js";
import { deviceLoginLimitedUntil, recordDeviceLoginLimit } from "../device-login-limit-store.js";
import { registerDevice } from "../device-store.js";

const CLAUDE = CONVERSATION_RUNTIME.CLAUDE_CODE;
const NOON = new Date("2026-12-03T12:00:00Z");
const ONE = new Date("2026-12-03T13:00:00Z");
const FIVE = new Date("2026-12-03T17:00:00Z");

it.layer(getTestDB())("a machine's own login's usage limit", (it) => {
  it.effect(
    "reads until its reset, the latest named word on it standing over a guess, and per harness",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const id = randomUUID();
        yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });

        yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: FIVE, named: true });
        assert.deepEqual(yield* deviceLoginLimitedUntil(owner, id, CLAUDE, NOON), FIVE);

        yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: ONE, named: false });
        assert.deepEqual(yield* deviceLoginLimitedUntil(owner, id, CLAUDE, NOON), FIVE, "guessed");

        yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: ONE, named: true });
        assert.deepEqual(yield* deviceLoginLimitedUntil(owner, id, CLAUDE, NOON), ONE, "replaced");
        assert.equal(yield* deviceLoginLimitedUntil(owner, id, CLAUDE, ONE), undefined, "reset");

        assert.equal(
          yield* deviceLoginLimitedUntil(owner, id, CONVERSATION_RUNTIME.CODEX, NOON),
          undefined,
          "another harness's login",
        );
      }),
  );

  it.effect("another account neither marks nor reads an account's machine", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const id = randomUUID();
      yield* registerDevice(owner, { id, name: "Studio", ...DEVICE_LAYOUT });

      yield* recordDeviceLoginLimit(other, id, CLAUDE, { resetsAt: FIVE, named: true });
      assert.equal(yield* deviceLoginLimitedUntil(owner, id, CLAUDE, NOON), undefined, "marked");

      yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: FIVE, named: true });
      assert.equal(yield* deviceLoginLimitedUntil(other, id, CLAUDE, NOON), undefined, "read");
    }),
  );
});
