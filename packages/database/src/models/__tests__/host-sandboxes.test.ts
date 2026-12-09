import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { getTestDB, hostSandboxOn, openAccounts, openHost } from "../../testing/index.js";
import {
  claimIdleHostSandbox,
  hostMachineOf,
  hostSandboxesOnDevice,
  hostSandboxNamed,
  recordHostSandbox,
} from "../host-sandboxes.js";

it.layer(getTestDB())("host sandboxes", (it) => {
  it.effect("are found by name, the deleted among them", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const sessionId = randomUUID();
      const running = hostSandboxOn(host, { sessionId });

      const deleted = {
        ...hostSandboxOn(host, { sessionId }),
        desiredState: HOST_SANDBOX_STATE.DELETED,
      };

      yield* recordHostSandbox(running);
      yield* recordHostSandbox(deleted);

      assert.deepEqual(yield* hostSandboxNamed(deleted.name), Option.some(deleted));
    }),
  );

  it.effect("and their machine are read only by the user who owns them", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const host = yield* openHost(owner);
      const theirs = hostSandboxOn(host, { sessionId: randomUUID() });

      yield* recordHostSandbox(theirs);

      assert.deepEqual(yield* hostSandboxesOnDevice(owner, host.deviceId), [theirs]);
      assert.deepEqual(yield* hostSandboxesOnDevice(other, host.deviceId), []);
      assert.ok(Option.isSome(yield* hostMachineOf(owner, host.deviceId)));
      assert.deepEqual(yield* hostMachineOf(other, host.deviceId), Option.none());
    }),
  );

  it.effect("are claimed idle only while still unused since the read, and only once", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const idle = hostSandboxOn(host, { sessionId: randomUUID() });
      const usedSince = hostSandboxOn(host, { sessionId: randomUUID() });
      const before = new Date(idle.lastUsedAt.getTime() + 60_000);
      const at = new Date(before.getTime() + 60_000);

      yield* recordHostSandbox(idle);
      yield* recordHostSandbox({ ...usedSince, lastUsedAt: before });

      assert.deepEqual(
        [
          yield* claimIdleHostSandbox(idle.name, before, at),
          yield* claimIdleHostSandbox(idle.name, before, at),
          yield* claimIdleHostSandbox(usedSince.name, before, at),
        ],
        [true, false, false],
      );
    }),
  );
});
