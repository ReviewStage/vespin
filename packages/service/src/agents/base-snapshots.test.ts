import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { RUNNER_UNIT } from "@repo/agent-runner/pins";
import { claimBaseSnapshotBuild, readyBaseSnapshotFor } from "@repo/database/models/base-snapshots";
import { getTestDB } from "@repo/database/testing";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import { Sandbox } from "@repo/sandbox";
import { MEMORY_CALL, MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { DateTime, Duration, Effect, Fiber, Layer, Logger, Option, Predicate } from "effect";
import { TestClock } from "effect/testing";
import type { TestContext } from "vitest";
import { agentImageFromDirectory, baseSnapshotBuildsQueuedWith } from "./base-snapshots.js";
import {
  AGENT_RUNNER_FOLDER,
  AgentImage,
  type AgentImageService,
  PROVISION_FILES,
  PROVISION_FOLDER,
} from "./coder-host/agent-image.js";

const BUILD_POLLS = 500;

const PUBLISH_STEP = Duration.millis(100);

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

const imageOf = (directory: string, sandbox: ReturnType<typeof memorySandbox>) =>
  Effect.provide(
    Effect.service(AgentImage),
    agentImageFromDirectory(directory).pipe(Layer.provide(sandbox.layer)),
  );

const queuedImageOf = (
  directory: string,
  sandbox: ReturnType<typeof memorySandbox>,
  sending: Parameters<typeof baseSnapshotBuildsQueuedWith>[0],
) =>
  Effect.provide(
    Effect.service(AgentImage),
    agentImageFromDirectory(directory).pipe(
      Layer.provide(Layer.merge(sandbox.layer, baseSnapshotBuildsQueuedWith(sending))),
    ),
  );

const olderBaseOf = (t: TestContext, sandbox: ReturnType<typeof memorySandbox>) =>
  Effect.gen(function* () {
    const first = yield* imageOf(yield* deployed(t, "first"), sandbox);
    yield* Effect.ignore(first.base(SANDBOX_SIZE.VCPUS));

    return yield* builtFor(first);
  });

const openedSettled = (image: AgentImageService) =>
  Effect.gen(function* () {
    const opening = yield* Effect.forkChild(image.base(SANDBOX_SIZE.VCPUS));

    for (let poll = 0; poll < BUILD_POLLS && opening.pollUnsafe() === undefined; poll += 1) {
      yield* TestClock.adjust(PUBLISH_STEP);
    }

    return (yield* Fiber.join(opening)).snapshotId;
  });

const builtFor = (image: AgentImageService) =>
  Effect.gen(function* () {
    const { hash } = yield* image.provision;

    const key = {
      provider: MEMORY_PROVIDER,
      namespace: "",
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
        assert.deepEqual(sent, [{ provisionHash: hash, vcpus: SANDBOX_SIZE.VCPUS }]);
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
      }).pipe(
        Effect.provide(
          Logger.layer([
            Logger.make(({ logLevel, message }) => {
              if (logLevel === "Error") errors.push([message].flat().map(String).join(" "));
            }),
          ]),
        ),
      );
    },
  );
});
