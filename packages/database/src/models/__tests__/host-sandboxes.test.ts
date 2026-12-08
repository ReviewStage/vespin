import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import { Effect, Option } from "effect";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { DEVICE_LAYOUT, getTestDB, openAccounts, openWorkspace } from "../../testing/index.js";
import { registerDevice } from "../device-store.js";
import {
  type HostSandbox,
  hostSandboxesOnDevice,
  hostSandboxesTagged,
  hostSandboxNamed,
  recordHostSandbox,
} from "../host-sandboxes.js";

const USED_AT = new Date("2026-12-07T12:00:00Z");

const openHost = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    const organizationId = yield* openWorkspace(userId);
    yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

    return { userId, deviceId, organizationId };
  });

const hostSandbox = (
  owner: { readonly userId: string; readonly deviceId: string; readonly organizationId: string },
  sessionId: string,
): HostSandbox => ({
  ...owner,
  name: `agent-${randomUUID()}`,
  kind: HOST_SANDBOX_KIND.AGENT,
  tags: { sessionId },
  imageDigest: "sha256:fixture",
  arch: DEVICE_ARCH.ARM64,
  desiredState: HOST_SANDBOX_STATE.RUNNING,
  lastUsedAt: USED_AT,
});

it.layer(getTestDB())("host sandboxes", (it) => {
  it.effect("are found by name and by a tag, the deleted left out of the tag", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const sessionId = randomUUID();
      const running = hostSandbox(host, sessionId);
      const deleted = { ...hostSandbox(host, sessionId), desiredState: HOST_SANDBOX_STATE.DELETED };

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
      const theirs = hostSandbox(host, randomUUID());

      yield* recordHostSandbox(theirs);

      assert.deepEqual(yield* hostSandboxesOnDevice(owner, host.deviceId), [theirs]);
      assert.deepEqual(yield* hostSandboxesOnDevice(other, host.deviceId), []);
    }),
  );
});
