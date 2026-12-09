import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { registerDevice } from "@repo/database/models/device-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  answerSandboxRequest,
  claimSandboxRequest,
  sandboxRequestsWaiting,
} from "@repo/database/models/sandbox-request-store";
import { agentTable } from "@repo/database/schemas/agent";
import { device } from "@repo/database/schemas/device";
import { sandboxRequest } from "@repo/database/schemas/device-agent";
import { conversations } from "@repo/database/schemas/storage";
import {
  DEVICE_LAYOUT,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_MACHINE, MAC_PRESENCE } from "@repo/features/agent-wire";
import {
  DEVICE_ARCH,
  DEVICE_CAPABILITY,
  type DeviceAgentObject,
} from "@repo/features/device-agent-wire";
import {
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
} from "@repo/features/sandbox-request-wire";
import {
  PUT_AWAY,
  putAwayChecked,
  SANDBOX_CAPABILITY,
  SANDBOX_PLACEMENT,
  SandboxRegistry,
  SandboxUnsupported,
  sandboxRegistry,
} from "@repo/sandbox";
import { type MemorySandbox, memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import {
  Clock,
  Context,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { TestClock } from "effect/testing";
import { beforeWorkspaceDeletion } from "../../accounts/workspace-deletion.js";
import {
  archivedInBackground,
  deletedWithWorkspace,
  sessionSandboxesLayer,
} from "../session-sandboxes.js";
import { hostSandboxEntry } from "./host-provider.js";

const KEYS = Redacted.make(`1:${randomBytes(32).toString("base64")}`);

const RING = Result.getOrThrow(parseKeyRing(KEYS));

const DIGEST = `sha256:${"ab".repeat(32)}`;

const PINNED_IMAGE = `ghcr.io/reviewstage/agent-image@${DIGEST}`;

const IMAGE_ACCOUNTS: readonly unknown[] = ["root", "ubuntu"];

const SECRET = "fixture-secret-7c41e9";

const WORKSPACE_VALUE = "fixture-workspace-value-52b0d3";

const ENV_FOLDER = "/tmp/.sandbox-env";

const DEVICE_POLL = Duration.millis(250);

const WrittenSchema = Schema.Struct({
  files: Schema.Array(Schema.Struct({ path: Schema.String, contents: Schema.String })),
});

const RunSchema = Schema.Struct({ command: Schema.Array(Schema.String) });

interface Seen {
  readonly kind: string;
  readonly args: DeviceAgentObject;
  readonly row: string;
}

const writtenOf = Schema.decodeUnknownSync(WrittenSchema);

const runOf = Schema.decodeUnknownSync(RunSchema);

const plainOf = (base64: string) => Buffer.from(base64, "base64").toString("utf8");

const storedRow = (id: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ args: sandboxRequest.sealedArgs })
        .from(sandboxRequest)
        .where(eq(sandboxRequest.id, id)),
    ),
    (rows) => rows[0]?.args ?? "",
  );

async function leftBehind(
  provider: MemorySandbox["provider"],
  name: string,
  paths: readonly string[],
): Promise<readonly string[]> {
  const sandbox = await provider.sandbox.getById(name);
  const left: string[] = [];

  for (const path of paths) {
    if (sandbox === null || (await sandbox.filesystem.exists(path))) left.push(path);
  }

  return left;
}

async function answerFrom(
  provider: MemorySandbox["provider"],
  name: string,
  kind: string,
  args: DeviceAgentObject,
): Promise<SandboxOutcome> {
  if (kind === SANDBOX_REQUEST_KIND.CREATE) {
    if (IMAGE_ACCOUNTS.includes(args["user"])) {
      return { outcome: SANDBOX_OUTCOME.FAILED, reason: "useradd: the user already exists" };
    }

    await provider.sandbox.create({ name });

    return {
      outcome: SANDBOX_OUTCOME.DONE,
      answer: { kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64 },
    };
  }

  const sandbox = await provider.sandbox.getById(name);

  if (sandbox === null) return { outcome: SANDBOX_OUTCOME.FAILED, reason: "no such VM" };

  if (kind === SANDBOX_REQUEST_KIND.DELETE) {
    await provider.sandbox.destroy(name);

    return { outcome: SANDBOX_OUTCOME.DONE, answer: { kind: SANDBOX_REQUEST_KIND.DELETE } };
  }

  if (kind === SANDBOX_REQUEST_KIND.STOP) {
    return { outcome: SANDBOX_OUTCOME.DONE, answer: { kind: SANDBOX_REQUEST_KIND.STOP } };
  }

  if (kind === SANDBOX_REQUEST_KIND.GET) {
    return {
      outcome: SANDBOX_OUTCOME.DONE,
      answer: { kind: SANDBOX_REQUEST_KIND.GET, state: SANDBOX_VM_STATE.RUNNING },
    };
  }

  if (kind === SANDBOX_REQUEST_KIND.WRITE_FILES) {
    for (const file of writtenOf(args).files) {
      await sandbox.filesystem.writeFile(file.path, plainOf(file.contents));
    }

    return { outcome: SANDBOX_OUTCOME.DONE, answer: { kind: SANDBOX_REQUEST_KIND.WRITE_FILES } };
  }

  if (kind === SANDBOX_REQUEST_KIND.RUN) {
    const ran = await sandbox.runCommand(runOf(args).command.at(-1) ?? "");

    return {
      outcome: SANDBOX_OUTCOME.DONE,
      answer: {
        kind: SANDBOX_REQUEST_KIND.RUN,
        exitCode: ran.exitCode,
        stdout: ran.stdout,
        stderr: ran.stderr,
      },
    };
  }

  return { outcome: SANDBOX_OUTCOME.UNSUPPORTED };
}

const deviceAnswered = (
  userId: string,
  deviceId: string,
  provider: MemorySandbox["provider"],
  seen: Seen[],
) =>
  Effect.gen(function* () {
    for (const waiting of yield* sandboxRequestsWaiting(userId, deviceId)) {
      const row = yield* storedRow(waiting.id);
      const claimed = yield* claimSandboxRequest(RING, userId, deviceId, waiting.id);

      if (Option.isNone(claimed)) continue;
      seen.push({ kind: waiting.kind, args: claimed.value.args, row });

      const outcome = yield* Effect.promise(() =>
        answerFrom(provider, waiting.sandboxName, waiting.kind, claimed.value.args),
      );

      yield* answerSandboxRequest(RING, userId, deviceId, waiting.id, outcome);
    }
  });

const answeredUntilDone = <A, E>(
  asked: Effect.Effect<A, E>,
  answering: Effect.Effect<void, unknown, DatabaseServices>,
) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(asked);

    while (fiber.pollUnsafe() === undefined) {
      yield* answering;
      yield* TestClock.adjust(DEVICE_POLL);
    }

    return yield* Fiber.join(fiber);
  });

const openHostDevice = Effect.gen(function* () {
  const userId = yield* openAccount;
  const deviceId = randomUUID();

  yield* registerDevice(userId, {
    id: deviceId,
    name: "Studio",
    ...DEVICE_LAYOUT,
    capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
  });

  return { userId, deviceId };
});

const openHostAgentWithVm = Effect.gen(function* () {
  const { userId, deviceId } = yield* openHostDevice;
  const organizationId = yield* openWorkspace(userId);
  const agentId = yield* openAgentOnOwnTask(userId, organizationId);
  const sessionId = `wrun_${randomUUID()}`;
  const memory = memorySandbox();
  const seen: Seen[] = [];
  const context = yield* Effect.context<DatabaseServices>();
  const answering = Effect.orDie(deviceAnswered(userId, deviceId, memory.provider, seen));

  const registry = sandboxRegistry(
    [hostSandboxEntry({ context, keys: KEYS, image: Effect.succeed(PINNED_IMAGE) })],
    { deploymentDefault: undefined, unextendedCap: Duration.hours(5) },
  );

  const service = yield* registry.open({
    kind: SANDBOX_PLACEMENT.DEVICE,
    provider: SANDBOX_PROVIDER.HOST,
    userId,
    deviceId,
    arch: DEVICE_ARCH.ARM64,
  });

  const made = yield* answeredUntilDone(
    service.create({
      label: `agent-sandbox-${randomUUID()}`,
      from: { blank: true },
      tags: {},
      env: {},
    }),
    answering,
  );

  const db = yield* Database;

  const [agent] = yield* db
    .update(agentTable)
    .set({ machine: AGENT_MACHINE.DEVICE, deviceId, sandboxProvider: SANDBOX_PROVIDER.HOST })
    .where(eq(agentTable.id, agentId))
    .returning({ conversationId: agentTable.conversationId });

  yield* db
    .update(conversations)
    .set({ runtimeSessionId: sessionId })
    .where(eq(conversations.id, agent?.conversationId ?? ""));

  yield* adoptedSessionSandbox(
    { sessionId, agentId, recordedAt: new Date(yield* Clock.currentTimeMillis) },
    { provider: SANDBOX_PROVIDER.HOST, namespace: registry.namespace, instanceId: made.name },
  );

  return { userId, organizationId, agentId, memory, answering, registry, made };
});

it.layer(getTestDB())("a host VM reached through its device's requests", (it) => {
  it.effect(
    "hands a command's secret env only in a sealed file body it removes, never in a command or a row",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId } = yield* openHostDevice;
        const memory = memorySandbox();
        const seen: Seen[] = [];
        const context = yield* Effect.context<DatabaseServices>();
        const answering = Effect.orDie(deviceAnswered(userId, deviceId, memory.provider, seen));

        const registry = sandboxRegistry(
          [hostSandboxEntry({ context, keys: KEYS, image: Effect.succeed(PINNED_IMAGE) })],
          { deploymentDefault: undefined, unextendedCap: Duration.hours(5) },
        );

        const service = yield* registry.open({
          kind: SANDBOX_PLACEMENT.DEVICE,
          provider: SANDBOX_PROVIDER.HOST,
          userId,
          deviceId,
          arch: DEVICE_ARCH.ARM64,
        });

        const env = { TOKEN: SECRET, REGION: WORKSPACE_VALUE };

        const opened = yield* answeredUntilDone(
          Effect.gen(function* () {
            const made = yield* service.create({
              label: `agent-sandbox-${randomUUID()}`,
              from: { blank: true },
              tags: {},
              env: {},
            });

            yield* service.run(made, { command: "printenv", args: ["TOKEN"], env });
            yield* service.start(made, { command: "sleep", args: ["1"], env, sudo: false });

            return made;
          }),
          answering,
        );

        const written = seen
          .filter((each) => each.kind === SANDBOX_REQUEST_KIND.WRITE_FILES)
          .flatMap((each) => writtenOf(each.args).files);

        const envHanded = written.filter((file) => plainOf(file.contents).includes(ENV_FOLDER));
        assert.equal(envHanded.length, 2, "the run and the start each hand their env in a file");

        for (const each of seen) {
          for (const value of [SECRET, WORKSPACE_VALUE]) {
            assert.ok(!each.row.includes(value), `a ${each.kind} row holds ${value}`);
          }

          for (const file of written) {
            assert.ok(!each.row.includes(file.contents), `a ${each.kind} row holds a file body`);
          }

          if (each.kind !== SANDBOX_REQUEST_KIND.WRITE_FILES) {
            for (const value of [SECRET, WORKSPACE_VALUE]) {
              assert.ok(
                !JSON.stringify(each.args).includes(value),
                `a ${each.kind} names ${value}`,
              );
            }
          }
        }

        assert.deepEqual(
          memory.state.files.filter((each) => each.file.path.startsWith(ENV_FOLDER)),
          [],
          "an env file is left behind",
        );

        assert.deepEqual(
          yield* Effect.promise(() =>
            leftBehind(
              memory.provider,
              opened.name,
              written.map((file) => file.path),
            ),
          ),
          [],
          "an upload script is left behind",
        );
      }),
  );

  it.effect("refuses a port at once as unsupported, asking the Mac nothing", () =>
    Effect.gen(function* () {
      const { userId, deviceId } = yield* openHostDevice;
      const context = yield* Effect.context<DatabaseServices>();

      const registry = sandboxRegistry(
        [hostSandboxEntry({ context, keys: KEYS, image: Effect.succeed(PINNED_IMAGE) })],
        { deploymentDefault: undefined, unextendedCap: Duration.hours(5) },
      );

      const service = yield* registry.open({
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider: SANDBOX_PROVIDER.HOST,
        userId,
        deviceId,
        arch: DEVICE_ARCH.ARM64,
      });

      const routed = yield* Effect.flip(service.route(`agent-sandbox-${randomUUID()}`, 9400));

      assert.ok(routed instanceof SandboxUnsupported, routed.message);
      assert.equal(routed.capability, SANDBOX_CAPABILITY.PORTS);

      const asked = yield* Database.use((db) =>
        db.select().from(sandboxRequest).where(eq(sandboxRequest.deviceId, deviceId)),
      );

      assert.deepEqual(asked, []);
    }),
  );

  it.effect(
    "creates a VM on the Mac under the instance it answers, and puts it away by stopping it, never deleting or snapshotting it",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId } = yield* openHostDevice;
        const memory = memorySandbox();
        const seen: Seen[] = [];
        const context = yield* Effect.context<DatabaseServices>();
        const answering = Effect.orDie(deviceAnswered(userId, deviceId, memory.provider, seen));

        const registry = sandboxRegistry(
          [hostSandboxEntry({ context, keys: KEYS, image: Effect.succeed(PINNED_IMAGE) })],
          { deploymentDefault: undefined, unextendedCap: Duration.hours(5) },
        );

        const service = yield* registry.open({
          kind: SANDBOX_PLACEMENT.DEVICE,
          provider: SANDBOX_PROVIDER.HOST,
          userId,
          deviceId,
          arch: DEVICE_ARCH.ARM64,
        });

        assert.equal(yield* service.putAway, PUT_AWAY.PAUSE);

        const made = yield* answeredUntilDone(
          Effect.gen(function* () {
            const created = yield* service.create({
              label: `agent-sandbox-${randomUUID()}`,
              from: { blank: true },
              tags: {},
              env: {},
            });

            yield* service.pause(created);

            return created;
          }),
          answering,
        );

        assert.notEqual(
          yield* Effect.promise(() => memory.provider.sandbox.getById(made.name)),
          null,
          "the create answered an instance the Mac does not hold",
        );

        assert.deepEqual(
          seen.flatMap((each) => (each.kind === SANDBOX_REQUEST_KIND.GET ? [] : [each.kind])),
          [SANDBOX_REQUEST_KIND.CREATE, SANDBOX_REQUEST_KIND.STOP],
        );
      }),
  );

  it.effect("deletes a VM its Mac was away for at the next delete once the Mac is back", () =>
    Effect.gen(function* () {
      const { userId, deviceId } = yield* openHostDevice;
      const memory = memorySandbox();
      const seen: Seen[] = [];
      const context = yield* Effect.context<DatabaseServices>();
      const answering = Effect.orDie(deviceAnswered(userId, deviceId, memory.provider, seen));

      const registry = sandboxRegistry(
        [hostSandboxEntry({ context, keys: KEYS, image: Effect.succeed(PINNED_IMAGE) })],
        { deploymentDefault: undefined, unextendedCap: Duration.hours(5) },
      );

      const service = yield* registry.open({
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider: SANDBOX_PROVIDER.HOST,
        userId,
        deviceId,
        arch: DEVICE_ARCH.ARM64,
      });

      const made = yield* answeredUntilDone(
        service.create({
          label: `agent-sandbox-${randomUUID()}`,
          from: { blank: true },
          tags: {},
          env: {},
        }),
        answering,
      );

      const seenAt = (at: number) =>
        Database.use((db) =>
          db
            .update(device)
            .set({ lastSeenAt: new Date(at) })
            .where(eq(device.id, deviceId)),
        );

      const now = yield* Clock.currentTimeMillis;
      yield* seenAt(now - MAC_PRESENCE.FRESH_MS * 2);
      yield* Effect.ignore(service.delete(made.name));
      yield* seenAt(now);
      yield* answeredUntilDone(Effect.ignore(service.delete(made.name)), answering);

      assert.equal(yield* Effect.promise(() => memory.provider.sandbox.getById(made.name)), null);
    }),
  );

  it.effect("deletes a host agent's VM on its Mac when the agent is archived", () =>
    Effect.gen(function* () {
      const { userId, agentId, memory, answering, registry, made } = yield* openHostAgentWithVm;

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ archivedAt: new Date(0) })
          .where(eq(agentTable.id, agentId)),
      );

      yield* answeredUntilDone(
        archivedInBackground(
          { sessionSandboxes: sessionSandboxesLayer, keepAwake: (work) => work },
          [{ id: agentId, userId }],
        ).pipe(
          Effect.provide(Layer.succeed(SandboxRegistry, registry)),
          Effect.provideContext(yield* Effect.context<DatabaseServices>()),
        ),
        answering,
      );

      assert.equal(yield* Effect.promise(() => memory.provider.sandbox.getById(made.name)), null);
    }),
  );

  it.effect("deletes a host agent's VM on its Mac when its workspace is deleted", () =>
    Effect.gen(function* () {
      const { organizationId, memory, answering, registry, made } = yield* openHostAgentWithVm;

      const registered = Layer.succeed(SandboxRegistry, registry);

      const pending = yield* beforeWorkspaceDeletion(organizationId).pipe(
        Effect.provide(registered),
      );

      yield* answeredUntilDone(
        deletedWithWorkspace(
          { sessionSandboxes: sessionSandboxesLayer, keepAwake: (work) => work },
          pending.sessions,
          pending.seeds,
        ).pipe(Effect.provide(registered)),
        answering,
      );

      assert.equal(yield* Effect.promise(() => memory.provider.sandbox.getById(made.name)), null);
    }),
  );
});

it.effect(
  "builds the host entry's provider for the registry's put-away probe with no store, image or Mac",
  () =>
    Effect.gen(function* () {
      // SAFETY: an empty context stands where the store would be, so any read of it fails the probe.
      const noStore = Context.empty() as Context.Context<DatabaseServices>;

      const entry = hostSandboxEntry({
        context: noStore,
        keys: undefined,
        image: Effect.die("read"),
      });

      assert.deepEqual(yield* putAwayChecked([entry]), [entry]);
    }),
);
