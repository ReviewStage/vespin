import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { getTestDB, hostSandboxOn, openAccounts, openHost } from "../../testing/index.js";
import {
  hostSandboxesOnDevice,
  hostSandboxesTagged,
  hostSandboxNamed,
  recordHostSandbox,
} from "../host-sandboxes.js";

it.layer(getTestDB())("host sandboxes", (it) => {
  it.effect("are found by name and by a tag, the deleted left out of the tag", () =>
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
      assert.deepEqual(yield* hostSandboxesTagged("sessionId", sessionId), [running]);
    }),
  );

  it.effect("on a device are read only by the user who owns them", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const host = yield* openHost(owner);
      const theirs = hostSandboxOn(host, { sessionId: randomUUID() });

      yield* recordHostSandbox(theirs);

      assert.deepEqual(yield* hostSandboxesOnDevice(owner, host.deviceId), [theirs]);
      assert.deepEqual(yield* hostSandboxesOnDevice(other, host.deviceId), []);
    }),
  );
});
