import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  answerSandboxRequest,
  claimSandboxRequest,
  sandboxRequestsWaiting,
} from "@repo/database/models/sandbox-request-store";
import { agentTable } from "@repo/database/schemas/agent";
import { sandboxRequest } from "@repo/database/schemas/device-agent";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openHost } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_ARCH, type DeviceAgentObject } from "@repo/features/device-agent-wire";
import {
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
} from "@repo/features/sandbox-request-wire";
import {
  SANDBOX_CAPABILITY,
  type SandboxCreate,
  type SandboxError,
  type SandboxService,
  SandboxUnsupported,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Fiber, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { hostSandboxOf } from "./host-sandbox.js";

const KEYS = Redacted.make(`1:${randomBytes(32).toString("base64")}`);

const RING = Result.getOrThrow(parseKeyRing(KEYS));

const DIGEST = `sha256:${"ab".repeat(32)}`;

const PINNED_IMAGE = `ghcr.io/reviewstage/agent-image@${DIGEST}`;

const SECRET = "fixture-secret-7c41e9";

const DEVICE_POLL = Duration.millis(250);

interface Seen {
  readonly kind: string;
  readonly args: DeviceAgentObject;
  readonly sealed: string;
}

interface FakeMac {
  readonly vms: Map<string, typeof SANDBOX_VM_STATE.RUNNING | typeof SANDBOX_VM_STATE.STOPPED>;
  readonly seen: Seen[];
  refusesDelete: boolean;
}

function answerOf(mac: FakeMac, name: string, kind: string): SandboxOutcome {
  const DONE = SANDBOX_OUTCOME.DONE;
  const KIND = SANDBOX_REQUEST_KIND;

  if (kind === KIND.CREATE) {
    mac.vms.set(name, SANDBOX_VM_STATE.RUNNING);

    return { outcome: DONE, answer: { kind: KIND.CREATE, arch: DEVICE_ARCH.ARM64 } };
  }

  if (kind === KIND.GET) {
    const state = mac.vms.get(name) ?? SANDBOX_VM_STATE.MISSING;

    return { outcome: DONE, answer: { kind: KIND.GET, state } };
  }

  if (!mac.vms.has(name)) return { outcome: SANDBOX_OUTCOME.FAILED, reason: "no such VM" };

  if (kind === KIND.DELETE) {
    if (mac.refusesDelete) return { outcome: SANDBOX_OUTCOME.FAILED, reason: "busy" };
    mac.vms.delete(name);

    return { outcome: DONE, answer: { kind: KIND.DELETE } };
  }

  if (kind === KIND.STOP) {
    mac.vms.set(name, SANDBOX_VM_STATE.STOPPED);

    return { outcome: DONE, answer: { kind: KIND.STOP } };
  }

  if (kind === KIND.START) {
    mac.vms.set(name, SANDBOX_VM_STATE.RUNNING);

    return { outcome: DONE, answer: { kind: KIND.START } };
  }

  if (kind === KIND.START_COMMAND) return { outcome: DONE, answer: { kind: KIND.START_COMMAND } };

  if (kind === KIND.WRITE_STDIN) return { outcome: DONE, answer: { kind: KIND.WRITE_STDIN } };

  return { outcome: SANDBOX_OUTCOME.UNSUPPORTED };
}

const sealedOf = (id: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ sealed: sandboxRequest.sealedArgs })
        .from(sandboxRequest)
        .where(eq(sandboxRequest.id, id)),
    ),
    (rows) => rows[0]?.sealed ?? "",
  );

const macAnswered = (userId: string, deviceId: string, mac: FakeMac) =>
  Effect.gen(function* () {
    for (const waiting of yield* sandboxRequestsWaiting(userId, deviceId)) {
      const sealed = yield* sealedOf(waiting.id);
      const claimed = yield* claimSandboxRequest(RING, userId, deviceId, waiting.id);

      if (Option.isNone(claimed)) continue;
      mac.seen.push({ kind: waiting.kind, args: claimed.value.args, sealed });

      yield* answerSandboxRequest(
        RING,
        userId,
        deviceId,
        waiting.id,
        answerOf(mac, waiting.sandboxName, waiting.kind),
      );
    }
  });

const answeredUntilDone = <A, E>(
  asked: Effect.Effect<A, E>,
  answering: Effect.Effect<void, unknown, DatabaseServices>,
) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(asked);

    while (fiber.pollUnsafe() === undefined) {
      yield* Effect.orDie(answering);
      yield* TestClock.adjust(DEVICE_POLL);
    }

    return yield* Fiber.join(fiber);
  });

const openHostAgent = (onHost: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const host = yield* openHost(userId);
    const agentId = yield* openAgentOnOwnTask(userId, host.organizationId);

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          machine: AGENT_MACHINE.DEVICE,
          deviceId: host.deviceId,
          sandboxProvider: onHost ? SANDBOX_PROVIDER.HOST : null,
        })
        .where(eq(agentTable.id, agentId)),
    );

    const mac: FakeMac = { vms: new Map(), seen: [], refusesDelete: false };

    const api: SandboxService = hostSandboxOf({
      context: yield* Effect.context<DatabaseServices>(),
      keys: KEYS,
      image: Effect.succeed(PINNED_IMAGE),
    });

    const ask: SandboxCreate = {
      name: `agent-sandbox-${randomUUID()}`,
      provider: SANDBOX_PROVIDER.HOST,
      from: { image: "vcr.vercel.com/cloud-image" },
      drive: { own: true, at: "/workspace" },
      tags: { sessionId: randomUUID(), agentId, organizationId: host.organizationId },
      env: {},
    };

    const answering = macAnswered(userId, host.deviceId, mac);

    return { ...host, agentId, mac, api, ask, answering };
  });

it.layer(getTestDB())("a host sandbox", (it) => {
  it.effect(
    "makes a host agent's VM on its own Mac from the pinned digest, its secrets only sealed",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering, userId, deviceId } = yield* openHostAgent(true);

        const opened = yield* answeredUntilDone(api.getOrCreate(ask), answering);

        const commandId = yield* answeredUntilDone(
          api.start(opened, {
            command: "node",
            args: ["runner.mjs"],
            env: { MODEL_KEY: SECRET },
            user: "agent",
          }),
          answering,
        );

        yield* answeredUntilDone(api.writeStdin(opened, commandId, `${SECRET}\n`), answering);

        const create = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.CREATE);
        const started = mac.seen.find((each) => each.kind === SANDBOX_REQUEST_KIND.START_COMMAND);
        const row = yield* hostSandboxNamed(ask.name);

        assert.equal(create?.args["image"], DIGEST);
        assert.equal(create?.args["user"], "agent");
        assert.deepEqual(started?.args["env"], { MODEL_KEY: SECRET });
        assert.ok(mac.seen.every((each) => !each.sealed.includes(SECRET)));
        assert.deepEqual(
          Option.map(row, (each) => [each.userId, each.deviceId]),
          Option.some([userId, deviceId]),
        );
      }),
  );

  it.effect("makes no VM for an agent that was not started on its Mac's VMs", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(false);

      const made = yield* Effect.result(answeredUntilDone(api.getOrCreate(ask), answering));

      assert.equal(Result.isFailure(made) && made.failure._tag, "SandboxUnavailable");
      assert.deepEqual(mac.seen, []);
      assert.deepEqual(yield* hostSandboxNamed(ask.name), Option.none());
    }),
  );

  it.effect(
    "keeps a released VM's disk, and forgets the VM only once its Mac answers the delete",
    () =>
      Effect.gen(function* () {
        const { api, ask, mac, answering } = yield* openHostAgent(true);

        yield* answeredUntilDone(api.getOrCreate(ask), answering);
        yield* answeredUntilDone(api.delete(ask.name), answering);

        const released = yield* hostSandboxNamed(ask.name);

        assert.equal(mac.vms.get(ask.name), SANDBOX_VM_STATE.STOPPED);
        assert.equal(yield* api.ownDriveStands(ask.name), true);

        mac.refusesDelete = true;
        yield* Effect.result(answeredUntilDone(api.deleteDrive(ask.name), answering));
        const refused = yield* api.ownDriveStands(ask.name);

        mac.refusesDelete = false;
        yield* answeredUntilDone(api.deleteDrive(ask.name), answering);

        assert.deepEqual(
          Option.map(released, (each) => each.desiredState),
          Option.some(HOST_SANDBOX_STATE.STOPPED),
        );
        assert.equal(refused, true);
        assert.equal(mac.vms.has(ask.name), false);
        assert.equal(yield* api.ownDriveStands(ask.name), false);
      }),
  );

  it.effect("refuses what a VM on a Mac cannot do as unsupported, before asking the Mac", () =>
    Effect.gen(function* () {
      const { api, ask, mac, answering } = yield* openHostAgent(true);

      const capabilityOf = <A>(refused: Effect.Effect<A, SandboxError>) =>
        Effect.map(Effect.flip(answeredUntilDone(refused, answering)), (failure) =>
          failure instanceof SandboxUnsupported ? failure.capability : failure._tag,
        );

      const refusals = [
        yield* capabilityOf(api.updatePorts(ask.name, [3000])),
        yield* capabilityOf(api.openInteractive(ask.name)),
        yield* capabilityOf(api.snapshot(ask.name, Duration.days(1))),
        yield* capabilityOf(
          api.create({ ...ask, drive: { fork: { base: "workspace" }, at: "/workspace" } }),
        ),
      ];

      assert.deepEqual(refusals, [
        SANDBOX_CAPABILITY.PORTS,
        SANDBOX_CAPABILITY.INTERACTIVE,
        SANDBOX_CAPABILITY.SNAPSHOT,
        SANDBOX_CAPABILITY.DRIVE_FORK,
      ]);
      assert.deepEqual(mac.seen, []);
    }),
  );
});
