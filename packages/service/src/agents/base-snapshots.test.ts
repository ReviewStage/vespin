import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { RUNNER_UNIT } from "@repo/agent-runner/pins";
import { Database } from "@repo/database/core/query";
import {
  type BaseSnapshotKey,
  baseSnapshotBuildFailed,
  claimBaseSnapshotBuild,
  readyBaseSnapshotFor,
} from "@repo/database/models/base-snapshots";
import { baseSnapshotTable } from "@repo/database/schemas";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import {
  type ImageNotReady,
  Sandbox,
  SandboxRegistry,
  type SandboxUnavailable,
} from "@repo/sandbox";
import { MEMORY_CALL, MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { and, eq, sql } from "drizzle-orm";
import {
  DateTime,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  type LogLevel,
  Option,
  Predicate,
  Queue,
  type Ref,
} from "effect";
import { TestClock } from "effect/testing";
import type { TestContext } from "vitest";
import { openAgentSandbox } from "./agent-sandbox-open.js";
import { agentImageFromDirectory, baseSnapshotBuildsQueuedWith } from "./base-snapshots.js";
import {
  AGENT_RUNNER_FOLDER,
  AgentImage,
  type AgentImageService,
  type AgentSnapshotSource,
  PROVISION_FILES,
  PROVISION_FOLDER,
} from "./coder-host/agent-image.js";
import { deploymentSandboxLayer } from "./deployment-sandboxes.js";

const BUILD_POLLS = 500;

const PUBLISH_STEP = Duration.millis(100);

const OPEN_POLLS = 3;

const OPEN_SPACING = Duration.seconds(10);

const TRIES_OF_ONE_PUBLICATION = 3;

const loggedAt = (level: LogLevel.LogLevel, lines: string[]) =>
  Logger.layer([
    Logger.make(({ logLevel, message }) => {
      if (logLevel === level) lines.push([message].flat().map(String).join(" "));
    }),
  ]);

const deployed = (t: TestContext, provisioning: string) =>
  Effect.promise(async () => {
    const directory = await temporaryDirectory(t, "base-snapshot-");
    await mkdir(join(directory, PROVISION_FOLDER));
    await mkdir(join(directory, AGENT_RUNNER_FOLDER));
    await Promise.all([
      ...PROVISION_FILES.map((name) =>
        writeFile(join(directory, PROVISION_FOLDER, name), `${name} ${provisioning}`),
      ),
      ...Object.values(RUNNER_UNIT).map((name) =>
        writeFile(join(directory, AGENT_RUNNER_FOLDER, name), `${name} at ${provisioning}`),
      ),
    ]);

    return directory;
  });

interface OpenedOn {
  readonly layer: Layer.Layer<SandboxRegistry>;
  readonly service: Sandbox["Service"];
}

interface BoundImage extends Omit<AgentImageService, "base" | "baseGone" | "fromBase"> {
  readonly base: (
    vcpus: number | undefined,
    published?: Ref.Ref<boolean>,
  ) => Effect.Effect<AgentSnapshotSource, SandboxUnavailable | ImageNotReady>;
  readonly baseGone: (snapshotId: string) => Effect.Effect<void>;
  readonly fromBase: (
    vcpus: number | undefined,
    published?: Ref.Ref<boolean>,
  ) => <A, E, R>(
    create: (from: AgentSnapshotSource) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | SandboxUnavailable | ImageNotReady, Exclude<R, Sandbox>>;
}

const onSandbox = (image: AgentImageService, sandbox: OpenedOn): BoundImage => ({
  ...image,
  base: (vcpus, published) =>
    Effect.provideService(image.base(vcpus, published), Sandbox, sandbox.service),
  baseGone: (snapshotId) =>
    Effect.provideService(image.baseGone(snapshotId), Sandbox, sandbox.service),
  fromBase: (vcpus, published) => (create) =>
    Effect.provideService(image.fromBase(vcpus, published)(create), Sandbox, sandbox.service),
});

const imageOf = (directory: string, sandbox: OpenedOn) =>
  Effect.provide(
    Effect.map(Effect.service(AgentImage), (image) => onSandbox(image, sandbox)),
    agentImageFromDirectory(directory).pipe(Layer.provide(sandbox.layer)),
  );

const queuedImageOf = (
  directory: string,
  sandbox: OpenedOn,
  sending: Parameters<typeof baseSnapshotBuildsQueuedWith>[0],
) =>
  Effect.provide(
    Effect.map(Effect.service(AgentImage), (image) => onSandbox(image, sandbox)),
    agentImageFromDirectory(directory).pipe(
      Layer.provide(Layer.merge(sandbox.layer, baseSnapshotBuildsQueuedWith(sending))),
    ),
  );

const olderBaseOf = (t: TestContext, sandbox: OpenedOn) =>
  Effect.gen(function* () {
    const first = yield* imageOf(yield* deployed(t, "first"), sandbox);
    yield* Effect.ignore(first.base(SANDBOX_SIZE.VCPUS));

    return yield* builtFor(first);
  });

const openedSettled = (image: BoundImage) =>
  Effect.gen(function* () {
    const opening = yield* Effect.forkChild(image.base(SANDBOX_SIZE.VCPUS));

    while (opening.pollUnsafe() === undefined) {
      yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
      yield* TestClock.adjust(PUBLISH_STEP);
    }

    return (yield* Fiber.join(opening)).snapshotId;
  });

const exactKeyOf = (image: BoundImage) =>
  Effect.map(
    image.provision,
    ({ hash }): BaseSnapshotKey => ({
      provider: MEMORY_PROVIDER,
      namespace: "",
      provisionHash: hash,
      vcpus: SANDBOX_SIZE.VCPUS,
    }),
  );

const unreadableBuildOf = (image: BoundImage) =>
  Effect.gen(function* () {
    const key = yield* exactKeyOf(image);
    const now = yield* DateTime.nowAsDate;
    yield* claimBaseSnapshotBuild(key, now, now);

    yield* Database.use((db) =>
      db
        .update(baseSnapshotTable)
        .set({ state: sql`'retired'` })
        .where(
          and(
            eq(baseSnapshotTable.provisionHash, key.provisionHash),
            eq(baseSnapshotTable.vcpus, key.vcpus),
          ),
        ),
    );
  });

const builtFor = (image: BoundImage, namespace = "") =>
  Effect.gen(function* () {
    const { hash } = yield* image.provision;

    const key = {
      provider: MEMORY_PROVIDER,
      namespace,
      provisionHash: hash,
      vcpus: SANDBOX_SIZE.VCPUS,
    };

    for (let poll = 0; poll < BUILD_POLLS; poll += 1) {
      const ready = yield* readyBaseSnapshotFor(key);

      if (Option.isSome(ready) && ready.value.provisionHash === hash) return ready.value.snapshotId;
      yield* Effect.yieldNow;
    }

    return assert.fail("the base snapshot was never built");
  });

it.layer(getTestDB())("an agent's base snapshot", (it) => {
  it.effect(
    "is built by provisioning a blank sandbox, and a new provisioning builds behind the previous one",
    (t) =>
      Effect.gen(function* () {
        const sandbox = memorySandbox();
        const first = yield* imageOf(yield* deployed(t, "first"), sandbox);

        const waited = yield* Effect.flip(first.base(SANDBOX_SIZE.VCPUS));

        assert.equal(waited._tag, "ImageNotReady");

        const firstSnapshot = yield* builtFor(first);
        const [built] = sandbox.state.snapshots;

        assert.deepEqual((yield* first.base(SANDBOX_SIZE.VCPUS)).snapshotId, firstSnapshot);
        assert.ok(built !== undefined && built.id === firstSnapshot);
        assert.deepEqual(sandbox.state.deleted, [built.name]);
        assert.ok(sandbox.state.commands.some(({ ask }) => ask.args.includes("sudo-log-cleared")));
        assert.ok(
          sandbox.state.commands.some(
            (command) =>
              command.name === built.name &&
              command.ask.command === "sudo" &&
              command.ask.args.join(" ").endsWith("provision.sh"),
          ),
        );

        const second = yield* imageOf(yield* deployed(t, "second"), sandbox);

        assert.equal((yield* second.base(SANDBOX_SIZE.VCPUS)).snapshotId, firstSnapshot);

        const secondSnapshot = yield* builtFor(second);

        assert.notEqual(secondSnapshot, firstSnapshot);
        assert.equal((yield* second.base(SANDBOX_SIZE.VCPUS)).snapshotId, secondSnapshot);
      }),
  );
});

it.layer(getTestDB())("a plan-sized provider's base snapshot", (it) => {
  it.effect("is the one build every asked size opens", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({ planSized: true });

      const image = yield* imageOf(yield* deployed(t, "plan-sized"), sandbox);
      yield* Effect.ignore(image.base(8));

      const built = yield* builtFor(image);

      assert.equal((yield* image.base(4)).snapshotId, built);
      assert.equal((yield* image.base(8)).snapshotId, built);

      const { hash } = yield* image.provision;

      const keyed = yield* Database.use((db) =>
        db
          .select({ vcpus: baseSnapshotTable.vcpus })
          .from(baseSnapshotTable)
          .where(eq(baseSnapshotTable.provisionHash, hash)),
      );

      assert.deepEqual(
        keyed.map(({ vcpus }) => vcpus),
        [SANDBOX_SIZE.VCPUS],
      );
    }),
  );
});

it.layer(getTestDB())("an agent's expired base snapshot", (it) => {
  it.effect("is marked and built again when a create finds it gone", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox();
      const image = yield* imageOf(yield* deployed(t, "expiring"), sandbox);
      yield* Effect.ignore(image.base(SANDBOX_SIZE.VCPUS));
      const expired = yield* builtFor(image);
      sandbox.state.goneSnapshots.add(expired);

      const opened = yield* Effect.flip(
        image.fromBase(SANDBOX_SIZE.VCPUS)((base) =>
          Effect.flatMap(Effect.service(Sandbox), (api) =>
            api.create({
              label: "agent-sandbox-expiring",
              from: { snapshotId: base.snapshotId },
              tags: {},
              env: {},
            }),
          ).pipe(Effect.provide(sandbox.layer)),
        ),
      );

      assert.equal(opened._tag, "ImageNotReady");

      const rebuilt = yield* builtFor(image);

      assert.notEqual(rebuilt, expired);
    }),
  );
});

it.layer(getTestDB())("an agent's refused base snapshot", (it) => {
  it.effect("fails the open waiting on it with the provider's reason", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox({
        refuse: (call) =>
          call === MEMORY_CALL.CREATE
            ? {
                status: 429,
                message: "monthly quota used",
                limit: "quota_exceeded",
              }
            : undefined,
      });

      const image = yield* imageOf(yield* deployed(t, "refused"), sandbox);
      let waited = yield* Effect.flip(image.base(SANDBOX_SIZE.VCPUS));

      for (
        let poll = 0;
        poll < BUILD_POLLS && Predicate.isTagged(waited, "ImageNotReady");
        poll += 1
      ) {
        yield* Effect.yieldNow;
        waited = yield* Effect.flip(image.base(SANDBOX_SIZE.VCPUS));
      }

      assert.equal(waited._tag, "SandboxUnavailable");
      assert.equal("retryable" in waited && waited.retryable, false);
      assert.equal(
        waited.message.includes(
          "the sandbox image could not be built: the sandbox provider refused: plan limit (`quota_exceeded`)",
        ),
        true,
      );
    }),
  );
});

it.layer(getTestDB())("an agent's failed base snapshot", (it) => {
  it.effect(
    "fails the open with its reason and publishes a new build at once, each time it fails",
    (t) =>
      Effect.gen(function* () {
        const sandbox = memorySandbox();
        const sent: object[] = [];
        const messages: { readonly seenAt?: number | null }[] = [];

        const image = yield* queuedImageOf(
          yield* deployed(t, "failed"),
          sandbox,
          async (_topic, message, options) => {
            sent.push(options);
            messages.push(message);

            return { messageId: `message-${sent.length}` };
          },
        );

        const key = yield* exactKeyOf(image);
        const failedAt = yield* DateTime.nowAsDate;
        yield* claimBaseSnapshotBuild(key, failedAt, failedAt);
        yield* baseSnapshotBuildFailed(key, failedAt, failedAt, "the key was revoked");

        const first = yield* Effect.flip(image.base(SANDBOX_SIZE.VCPUS));

        expect(first._tag).toBe("SandboxUnavailable");
        expect("retryable" in first && first.retryable).toBe(false);
        expect(first.message).toContain(
          "the sandbox image could not be built: the key was revoked",
        );
        expect(sent).toHaveLength(1);
        expect(messages[0]?.seenAt).toBe(failedAt.getTime());

        yield* TestClock.adjust(Duration.seconds(1));
        const retriedAt = yield* DateTime.nowAsDate;

        expect(yield* claimBaseSnapshotBuild(key, retriedAt, retriedAt, failedAt)).toBe(true);

        yield* TestClock.adjust(Duration.seconds(1));
        yield* baseSnapshotBuildFailed(key, retriedAt, yield* DateTime.nowAsDate, "still revoked");
        yield* Effect.flip(image.base(SANDBOX_SIZE.VCPUS));

        expect(sent).toHaveLength(2);
        expect(messages[1]?.seenAt).not.toBe(failedAt.getTime());
        expect(yield* claimBaseSnapshotBuild(key, retriedAt, retriedAt, failedAt)).toBe(false);
        expect(sent.some((options) => "idempotencyKey" in options)).toBe(false);
      }),
  );
});

const unprovisionedOpen = (t: TestContext, provisioning: string, stderr: string) => {
  const logged: string[] = [];

  const logger = Logger.layer([
    Logger.make((options) => {
      logged.push([options.message].flat().map(String).join(" "));
    }),
  ]);

  return Effect.gen(function* () {
    const sandbox = memorySandbox({
      run: (command) =>
        command.ask.command === "sudo"
          ? {
              exitCode: 1,
              stdout: "== step: provision_node\n== step: provision_browsers\n",
              stderr,
            }
          : undefined,
    });

    const image = yield* imageOf(yield* deployed(t, provisioning), sandbox);
    let waited = yield* Effect.flip(image.base(SANDBOX_SIZE.VCPUS));

    for (
      let poll = 0;
      poll < BUILD_POLLS && Predicate.isTagged(waited, "ImageNotReady");
      poll += 1
    ) {
      yield* Effect.yieldNow;
      waited = yield* Effect.flip(image.base(SANDBOX_SIZE.VCPUS));
    }

    return { said: waited.message, logged };
  }).pipe(Effect.provide(logger));
};

it.layer(getTestDB())("an agent's unprovisioned base snapshot", (it) => {
  it.effect(
    "fails the open with the step and the command that failed, and logs it, its credentials scrubbed",
    (t) =>
      Effect.gen(function* () {
        const credential = "ghs_0123456789abcdefghijABCDEFGHIJ";

        const { said, logged } = yield* unprovisionedOpen(
          t,
          "unprovisioned",
          [
            `provision.sh: line 9: 'git clone https://x-access-token:${credential}@github.com/o/r' exited 1`,
            "/dev/root 20G 19G 1G 95% /",
          ].join("\n"),
        );

        assert.equal(
          said,
          "Sandbox call failed: sandbox unavailable: the sandbox image could not be built: provisioning exited 1 in provision_browsers: provision.sh: line 9: 'git clone https://[redacted]@github.com/o/r' exited 1",
        );
        assert.ok(
          logged.some((line) => line.includes("git clone https://[redacted]@github.com/o/r")),
        );
        assert.deepEqual(
          logged.filter((line) => line.includes(credential)),
          [],
        );
      }),
  );

  it.effect("keeps a long failing command to a bounded line", (t) =>
    Effect.gen(function* () {
      const { said } = yield* unprovisionedOpen(
        t,
        "unprovisioned at length",
        `provision.sh: line 9: 'npm install ${"some-package ".repeat(400)}' exited 1`,
      );

      assert.ok(
        said.startsWith(
          "Sandbox call failed: sandbox unavailable: the sandbox image could not be built: provisioning exited 1 in provision_browsers: provision.sh: line 9: 'npm install some-package",
        ),
      );
      assert.ok(said.length < 1000, `${said.length} characters`);
    }),
  );
});

it.layer(getTestDB())("a base snapshot of an older provisioning", (it) => {
  it.effect(
    "opens a new provisioning's agent, and its build is published once, not again while it builds",
    (t) =>
      Effect.gen(function* () {
        const sandbox = memorySandbox();
        const older = yield* olderBaseOf(t, sandbox);
        const sent: unknown[] = [];

        const second = yield* queuedImageOf(
          yield* deployed(t, "second"),
          sandbox,
          async (_topic, message) => {
            sent.push(message);

            return { messageId: `message-${sent.length}` };
          },
        );

        assert.equal(yield* openedSettled(second), older);

        const { hash } = yield* second.provision;
        const now = yield* DateTime.nowAsDate;

        const key = {
          provider: MEMORY_PROVIDER,
          namespace: "",
          provisionHash: hash,
          vcpus: SANDBOX_SIZE.VCPUS,
        };

        assert.equal(yield* claimBaseSnapshotBuild(key, now, now), true);
        assert.equal(yield* openedSettled(second), older);
        assert.deepEqual(sent, [
          {
            provider: MEMORY_PROVIDER,
            provisionHash: hash,
            vcpus: SANDBOX_SIZE.VCPUS,
            seenAt: null,
          },
        ]);
      }),
  );

  it.effect(
    "logs a build it could not publish as an error, and the next open publishes it again",
    (t) => {
      const errors: string[] = [];

      return Effect.gen(function* () {
        const sandbox = memorySandbox();
        const older = yield* olderBaseOf(t, sandbox);
        let sends = 0;

        const second = yield* queuedImageOf(yield* deployed(t, "unsent"), sandbox, async () => {
          sends += 1;

          throw new Error("the queue was unreachable");
        });

        assert.equal(yield* openedSettled(second), older);
        const firstSends = sends;

        assert.equal(errors.length, 1);
        assert.equal(yield* openedSettled(second), older);
        assert.ok(sends > firstSends);
        assert.equal(errors.length, 2);
      }).pipe(Effect.provide(loggedAt("Error", errors)));
    },
  );

  it.effect(
    "publishes with no queue idempotency key, publishes again at once after a failed build, and says which went unconfirmed",
    (t) => {
      const errors: string[] = [];

      return Effect.gen(function* () {
        const sandbox = memorySandbox();
        const older = yield* olderBaseOf(t, sandbox);
        const sent: object[] = [];
        let hanging = false;

        const second = yield* queuedImageOf(
          yield* deployed(t, "keyed"),
          sandbox,
          (_topic, _message, options) => {
            sent.push(options);

            return hanging
              ? new Promise(() => undefined)
              : Promise.reject(new Error("the queue refused the message"));
          },
        );

        assert.equal(yield* openedSettled(second), older);
        const rejected = sent.splice(0);

        expect(rejected).toHaveLength(TRIES_OF_ONE_PUBLICATION);
        expect(rejected.some((options) => "idempotencyKey" in options)).toBe(false);

        const key = yield* exactKeyOf(second);
        const claimedAt = yield* DateTime.nowAsDate;
        yield* claimBaseSnapshotBuild(key, claimedAt, claimedAt);
        yield* baseSnapshotBuildFailed(key, claimedAt, claimedAt, "the build was refused");
        hanging = true;

        assert.equal(yield* openedSettled(second), older);

        expect(sent).toHaveLength(TRIES_OF_ONE_PUBLICATION);
        assert.equal(errors.length, 2);
        assert.ok(errors[0]?.includes("rejected"));
        assert.ok(errors[1]?.includes("unconfirmed"));
      }).pipe(Effect.provide(loggedAt("Error", errors)));
    },
  );
});

it.layer(getTestDB())("an agent's base snapshot an open waits on", (it) => {
  it.effect("publishes its build once while an open waits through several polls for it", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox();
      const sent: unknown[] = [];

      const image = yield* queuedImageOf(
        yield* deployed(t, "waited"),
        sandbox,
        async (_topic, message) => {
          sent.push(message);

          return { messageId: `message-${sent.length}` };
        },
      );

      const settled = yield* Queue.unbounded<void>();
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

      const counted: BoundImage = {
        ...image,
        fromBase: (vcpus, published) => (create) =>
          Effect.onExit(image.fromBase(vcpus, published)(create), () =>
            Queue.offer(settled, undefined),
          ),
      };

      const opening = yield* Effect.forkChild(
        openAgentSandbox({
          sessionId: "wrun_waited",
          agentId,
          tags: {},
          vcpus: SANDBOX_SIZE.VCPUS,
          provider: undefined,
        }).pipe(
          Effect.provideService(AgentImage, counted),
          Effect.provideService(Sandbox, sandbox.service),
          Effect.provideService(SandboxRegistry, sandbox.registry),
        ),
      );

      for (let poll = 1; poll < OPEN_POLLS; poll += 1) {
        yield* Queue.take(settled);
        yield* TestClock.adjust(OPEN_SPACING);
      }

      yield* Queue.take(settled);
      yield* Fiber.interrupt(opening);

      assert.equal(sent.length, 1);
    }),
  );
});

it.layer(getTestDB())("a base snapshot whose own build row cannot be read", (it) => {
  it.effect(
    "opens on a ready base of an older provisioning without publishing, and fails an open with none",
    (t) => {
      const warnings: string[] = [];

      return Effect.gen(function* () {
        const sandbox = memorySandbox();
        const sent: unknown[] = [];

        const unread = yield* queuedImageOf(
          yield* deployed(t, "unread"),
          sandbox,
          async (_topic, message) => {
            sent.push(message);

            return { messageId: `message-${sent.length}` };
          },
        );

        yield* unreadableBuildOf(unread);
        const failed = yield* Effect.flip(unread.base(SANDBOX_SIZE.VCPUS));

        assert.equal(failed._tag, "SandboxUnavailable");

        const older = yield* olderBaseOf(t, sandbox);

        assert.equal((yield* unread.base(SANDBOX_SIZE.VCPUS)).snapshotId, older);
        assert.deepEqual(sent, []);
        assert.ok(warnings.some((line) => line.includes("build row could not be read")));
      }).pipe(Effect.provide(loggedAt("Warn", warnings)));
    },
  );
});

const PREVIEW = { VERCEL_ENV: "preview", DATABASE_URL: "postgres://preview.test/vespin" };

const onPreview = (sandbox: OpenedOn) =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;

    return {
      layer: Layer.succeed(SandboxRegistry, registry),
      service: yield* registry.cloud(registry.deploymentDefault),
    } satisfies OpenedOn;
  }).pipe(Effect.provide(deploymentSandboxLayer(sandbox.layer, PREVIEW)));

const productionRows = Database.use((db) =>
  db.select().from(baseSnapshotTable).where(eq(baseSnapshotTable.namespace, "")),
);

const createdOn = (image: BoundImage, label: string) =>
  image.fromBase(SANDBOX_SIZE.VCPUS)((base) =>
    Effect.flatMap(Effect.service(Sandbox), (api) =>
      api.create({ label, from: { snapshotId: base.snapshotId }, tags: {}, env: {} }),
    ),
  );

it.layer(getTestDB())("a Preview's base snapshot", (it) => {
  it.effect("is production's ready one of the same provisioning, which it can never delete", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox();
      const directory = yield* deployed(t, "shared");
      const production = yield* imageOf(directory, sandbox);
      yield* Effect.ignore(production.base(SANDBOX_SIZE.VCPUS));
      const ready = yield* builtFor(production);
      const rows = yield* productionRows;
      const preview = yield* onPreview(sandbox);
      const sent: unknown[] = [];

      const image = yield* queuedImageOf(directory, preview, async (_topic, message) => {
        sent.push(message);

        return { messageId: null };
      });

      const opened = yield* createdOn(image, "agent-sandbox-borrowing");
      yield* preview.service.deleteSnapshot(ready);

      assert.deepEqual(sandbox.state.sandboxes.get(opened.name)?.from, { snapshotId: ready });
      assert.deepEqual(sent, []);
      assert.equal(sandbox.state.goneSnapshots.has(ready), false);
      assert.deepEqual(yield* productionRows, rows);
    }),
  );

  it.effect("is built under its own namespace for a provisioning production never built", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox();
      const production = yield* imageOf(yield* deployed(t, "released"), sandbox);
      yield* Effect.ignore(production.base(SANDBOX_SIZE.VCPUS));
      const released = yield* builtFor(production);
      const rows = yield* productionRows;
      const preview = yield* onPreview(sandbox);
      const image = yield* imageOf(yield* deployed(t, "proposed"), preview);

      assert.equal(
        (yield* Effect.flip(createdOn(image, "agent-sandbox-early")))._tag,
        "ImageNotReady",
      );

      const own = yield* builtFor(image, preview.service.namespace);

      assert.notEqual(own, released);
      assert.equal((yield* image.base(SANDBOX_SIZE.VCPUS)).snapshotId, own);
      assert.deepEqual(yield* productionRows, rows);
    }),
  );

  it.effect("is built under its own namespace once production's is gone", (t) =>
    Effect.gen(function* () {
      const sandbox = memorySandbox();
      const directory = yield* deployed(t, "pruned");
      const production = yield* imageOf(directory, sandbox);
      yield* Effect.ignore(production.base(SANDBOX_SIZE.VCPUS));
      const pruned = yield* builtFor(production);
      sandbox.state.goneSnapshots.add(pruned);
      const rows = yield* productionRows;
      const preview = yield* onPreview(sandbox);
      const image = yield* imageOf(directory, preview);

      yield* Effect.ignore(createdOn(image, "agent-sandbox-pruned"));

      const own = yield* builtFor(image, preview.service.namespace);
      const opened = yield* createdOn(image, "agent-sandbox-rebuilt");

      assert.notEqual(own, pruned);
      assert.deepEqual(sandbox.state.sandboxes.get(opened.name)?.from, { snapshotId: own });
      assert.deepEqual(yield* productionRows, rows);
    }),
  );
});
