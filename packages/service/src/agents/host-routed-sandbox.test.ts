import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { registerDevice } from "@repo/database/models/device-store";
import { recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { DEVICE_LAYOUT, getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import { HostSandbox, Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Layer } from "effect";
import { hostRoutedSandboxLayer } from "./host-routed-sandbox.js";

const SESSION_TAG = "sessionId";

const ECHO = { command: "echo", args: ["routed"] } as const;

const hostedSandbox = (name: string, sessionId: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const organizationId = yield* openWorkspace(userId);
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

    yield* recordHostSandbox({
      name,
      userId,
      deviceId,
      organizationId,
      kind: HOST_SANDBOX_KIND.AGENT,
      tags: { [SESSION_TAG]: sessionId },
      imageDigest: "sha256:fixture",
      arch: DEVICE_ARCH.ARM64,
      desiredState: HOST_SANDBOX_STATE.RUNNING,
      lastUsedAt: new Date("2026-12-07T12:00:00Z"),
    });

    return deviceId;
  });

function providers() {
  const cloud = memorySandbox();
  const host = memorySandbox();

  const routed = hostRoutedSandboxLayer(cloud.layer).pipe(
    Layer.provide(Layer.succeed(HostSandbox, host.service)),
  );

  return { cloud, host, routed };
}

it.layer(getTestDB())("the Sandbox routed by sandbox name", (it) => {
  it.effect("sends a host sandbox's calls to the host and a cloud one's to Vercel", () => {
    const { cloud, host, routed } = providers();
    const [onHost, inCloud, created] = [randomUUID(), randomUUID(), randomUUID()];

    return Effect.gen(function* () {
      const deviceId = yield* hostedSandbox(onHost, randomUUID());
      host.stand({ name: onHost });
      cloud.stand({ name: inCloud });
      const sandbox = yield* Sandbox;

      yield* sandbox.run(onHost, ECHO);
      yield* sandbox.run(inCloud, ECHO);
      yield* sandbox.create({
        name: created,
        from: { image: "fixture" },
        tags: {},
        env: {},
        device: deviceId,
      });

      assert.deepEqual(
        host.state.commands.map((command) => command.name),
        [onHost],
      );
      assert.deepEqual(
        cloud.state.commands.map((command) => command.name),
        [inCloud],
      );
      assert.equal(host.state.sandboxes.has(created), true);
      assert.equal(cloud.state.sandboxes.has(created), false);
    }).pipe(Effect.provide(routed));
  });

  it.effect("lists a tag across the host and the cloud", () => {
    const { cloud, host, routed } = providers();
    const [onHost, inCloud, sessionId] = [randomUUID(), randomUUID(), randomUUID()];

    return Effect.gen(function* () {
      yield* hostedSandbox(onHost, sessionId);
      host.stand({ name: onHost, tags: { [SESSION_TAG]: sessionId } });
      cloud.stand({ name: inCloud, tags: { [SESSION_TAG]: sessionId } });

      const listed = yield* Effect.flatMap(Sandbox, (sandbox) =>
        sandbox.listTagged(SESSION_TAG, sessionId),
      );

      assert.deepEqual(listed.map((sandbox) => sandbox.name).sort(), [inCloud, onHost].sort());
    }).pipe(Effect.provide(routed));
  });

  it.effect("answers no sessions to bill for a host sandbox", () => {
    const { cloud, routed } = providers();
    const onHost = randomUUID();
    cloud.state.sessions.push({
      id: randomUUID(),
      sandboxName: onHost,
      ended: undefined,
      status: "running",
      region: "iad1",
      vcpus: 2,
      memoryMb: 4096,
      createdAt: 0,
      startedAt: 0,
      stoppedAt: undefined,
      durationMs: undefined,
      activeCpuMs: undefined,
      networkTransfer: undefined,
    });

    return Effect.gen(function* () {
      yield* hostedSandbox(onHost, randomUUID());

      assert.deepEqual(yield* Effect.flatMap(Sandbox, (sandbox) => sandbox.sessionsOf(onHost)), []);
    }).pipe(Effect.provide(routed));
  });
});
