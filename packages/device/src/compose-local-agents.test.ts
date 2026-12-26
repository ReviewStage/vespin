import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { DeviceAgentClaimedLine, DeviceAgentDevice, DeviceAgentUpdate } from "@repo/features";
import {
  CHECKOUT_IDENTITY_EXIT,
  CHECKOUT_IDENTITY_KEPT_SCRIPT,
  CHECKOUT_IDENTITY_VARIABLE,
} from "@repo/features/checkout-identity";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  type DeviceAgentLine,
  type DeviceAgentRelease,
  deviceAgentAttachmentsFolder,
  deviceAgentLayoutIn,
  deviceAgentsFolder,
  deviceAgentTempFolder,
  HOST_UPDATE,
} from "@repo/features/device-agent-wire";
import { HOST_TARGET } from "@repo/features/host-release";
import {
  Environment,
  type LocalAgentClis,
  LocalAgentPlatform,
  type ReportAttributes,
  Reporter,
} from "@repo/host/seams";
import { memoryFileSystem } from "@repo/host/testing/memory-file-system";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Clock, ConfigProvider, Deferred, Duration, Effect, Layer, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { type SystemErrorTag, systemError } from "effect/PlatformError";
import { TestClock } from "effect/testing";
import { composeLocalAgents, type LocalAgentsUpdate } from "./compose-local-agents.js";
import { hostUpdate } from "./daemon/host-update.js";
import { fakeClis } from "./testing/fake-clis.js";
import { type Script, scriptedSpawner } from "./testing/scripted-spawner.js";

const HOME = "/Users/dev";
const AGENT_ID = "6f1c2a4e-0b7d-4c55-9a3e-2d8f61b0c9a1";
const LINE_ID = "0e9b7c1d-5a2f-4e63-8b40-7c1d2e3f4a5b";

const GONE_LINE_ID = "3c5d7e9f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const STATE_ROOT = "/Users/dev/Library/Application Support/Vespin";

const MACHINE_TEMP = "/var/folders/dv/fixture/T";

const LAYOUT = deviceAgentLayoutIn(
  {
    agentsFolder: deviceAgentsFolder(HOME),
    tempFolder: deviceAgentTempFolder(MACHINE_TEMP),
    attachmentsFolder: deviceAgentAttachmentsFolder(STATE_ROOT),
  },
  AGENT_ID,
);

const SHELL_GATEWAY = {
  ANTHROPIC_BASE_URL: "http://127.0.0.1:8317",
  OPENAI_BASE_URL: "http://127.0.0.1:8317/v1",
  OTHER: "not a gateway variable",
};

const SECRET_ENV = { APP_RUNNER_TOKEN: "runner-secret" };

const RUNNER = "/opt/vespin-host/node/bin/node";
const CLIS = fakeClis();
const IDENTITY = { name: "Ada Lovelace", email: "7001+ada@users.noreply.github.com" };

const REACH_CHECK = "reach-check";

const SSH_AGENT = "/private/tmp/com.apple.launchd.fixture/Listeners";

const LAUNCH: DeviceAgentClaimedLine = {
  line: {
    id: LINE_ID,
    agentId: AGENT_ID,
    seq: 1,
    kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
    payload: {
      checkoutPath: LAYOUT.checkoutPath,
      repository: "acme/relay",
      startBranch: null,
      firstSequence: 0,
      identity: IDENTITY,
    },
  },
  secrets: { env: SECRET_ENV, stdin: "{}\n" },
};

const until = (holds: () => boolean) =>
  Effect.gen(function* () {
    for (let round = 0; round < 200 && !holds(); round += 1) {
      yield* TestClock.adjust(Duration.zero);
    }

    assert.ok(holds(), "the follower never got there");
  });

type Service = {
  held: Set<string>;
  refusing: number;
  refused: string[];
  settleTakes: Duration.Input;
  beatTakes: Duration.Input;
  release: DeviceAgentRelease | undefined;
};

const followingDevice = (
  ready: LocalAgentClis["ready"],
  options: {
    readonly claim?: (
      token: string | undefined,
    ) => Effect.Effect<DeviceAgentClaimedLine | { readonly claimed: false } | undefined>;
    readonly lines?: readonly DeviceAgentLine[];
    readonly linesAfter?: Duration.Input;
    readonly runsUntilSignaled?: boolean;
    readonly worktreeTakes?: Duration.Input;
    readonly worktreeFails?: boolean;
    readonly removeFails?: SystemErrorTag;
    readonly worktreeUnreadable?: boolean;
    readonly clock?: Clock.Clock;
    readonly update?: LocalAgentsUpdate;
    readonly writingTakes?: Duration.Input;
    readonly signInUnreached?: boolean;
    readonly worktreeStands?: boolean;
    readonly switchedOn?: Stream.Stream<boolean>;
    readonly identityUnset?: boolean;
    readonly recordFails?: SystemErrorTag;
  } = {},
) =>
  Effect.gen(function* () {
    const links = new Map<string, string>();
    const removed: string[] = [];

    const beside = new Map([
      [LAYOUT.folder, ["acme"]],
      [`${LAYOUT.folder}/acme`, ["api"]],
    ]);

    const disk = memoryFileSystem({
      ...(options.worktreeUnreadable === true && {
        readDirectory: (path: string) => Effect.succeed(beside.get(path) ?? []),
        readFileString: (path: string) =>
          Effect.fail(
            systemError({
              _tag: path.startsWith(`${LAYOUT.folder}/acme/api`) ? "PermissionDenied" : "NotFound",
              module: "FileSystem",
              method: "readFileString",
              pathOrDescriptor: path,
            }),
          ),
      }),
      remove: (path) =>
        Effect.suspend(() => {
          removed.push(path);

          return options.removeFails !== undefined && path.startsWith(LAYOUT.folder)
            ? Effect.fail(
                systemError({
                  _tag: options.removeFails,
                  module: "FileSystem",
                  method: "remove",
                  pathOrDescriptor: path,
                }),
              )
            : Effect.void;
        }),
      exists: (path) =>
        Effect.succeed(options.worktreeStands === true && path === `${LAYOUT.checkoutPath}/.git`),
      makeDirectory: (path) => {
        if (options.recordFails !== undefined && path === `${STATE_ROOT}/runner-groups`) {
          return Effect.fail(
            systemError({
              _tag: options.recordFails,
              module: "FileSystem",
              method: "makeDirectory",
              pathOrDescriptor: path,
            }),
          );
        }

        return options.writingTakes !== undefined && path.startsWith(LAYOUT.folder)
          ? Effect.sleep(options.writingTakes)
          : Effect.void;
      },
      writeFile: () => Effect.void,
      symlink: (target, path) => Effect.sync(() => void links.set(path, target)),
      realPath: (path) => Effect.succeed(path),
      readLink: (path) =>
        Effect.suspend(() => {
          const target = links.get(path);

          return target === undefined
            ? Effect.fail(
                systemError({
                  // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
                  _tag: "InvalidData",
                  module: "FileSystem",
                  method: "readLink",
                  pathOrDescriptor: path,
                }),
              )
            : Effect.succeed(target);
        }),
    });

    const { files } = disk;
    const worktreeBranches: (string | null)[] = [];
    let minted = 0;
    const signal = yield* Deferred.make<void>();

    const runner: Script =
      options.runsUntilSignaled === true
        ? {
            exitCode: 143,
            until: Deferred.await(signal),
            killed: Deferred.succeed(signal, undefined),
          }
        : { exitCode: 0, after: Duration.seconds(1) };

    const spawner = scriptedSpawner((program, args) => {
      if (program === "/bin/bash" && args[1] === "-i")
        return {
          stdout: `welcome back\n--vespin-gateway--${JSON.stringify(SHELL_GATEWAY)}`,
          exitCode: 0,
        };

      if (program === "/bin/bash" && args[0] === "-l")
        return { stdout: "/usr/bin:/bin", exitCode: 0 };

      if (program === "/bin/bash" && args[1] === REACH_CHECK)
        return { exitCode: options.signInUnreached === true ? 128 : 0 };

      if (program === "/bin/bash" && args[1] === CHECKOUT_IDENTITY_KEPT_SCRIPT)
        return { exitCode: options.identityUnset === true ? CHECKOUT_IDENTITY_EXIT.UNSET : 0 };

      if (program === "/bin/bash" && args[1] === "exit 0")
        return {
          exitCode: options.worktreeFails === true ? 1 : 0,
          after: options.worktreeTakes ?? Duration.zero,
        };

      if (program === "/bin/bash") return { exitCode: 0 };

      if (program === RUNNER) return runner;

      return undefined;
    });

    const registered: DeviceAgentDevice[] = [];
    const beats: number[] = [];
    const said: (DeviceAgentUpdate | undefined)[] = [];
    const reported: { line: string; attributes: ReportAttributes | undefined }[] = [];
    const settled: { id: string; exitCode?: number; unstarted?: string }[] = [];

    const service: Service = {
      held: new Set(),
      refusing: 0,
      refused: [],
      settleTakes: Duration.zero,
      beatTakes: Duration.zero,
      release: undefined,
    };

    let launched = false;

    const client = {
      register: (_deviceId: string, device: DeviceAgentDevice) =>
        Effect.sync(() => registered.push(device)).pipe(Effect.as(true)),
      beat: (_deviceId: string, updating?: DeviceAgentUpdate) =>
        Effect.gen(function* () {
          beats.push(registered.length);
          said.push(updating);
          const answer = { openLaunches: [...service.held] };
          const { release } = service;
          yield* Effect.sleep(service.beatTakes);

          return release === undefined ? answer : { ...answer, release };
        }),
      lines: () =>
        launched
          ? Effect.never
          : Effect.sync(() => {
              launched = true;

              return options.lines ?? [LAUNCH.line];
            }).pipe(Effect.delay(options.linesAfter ?? Duration.zero)),
      claimLine: (_deviceId: string, _id: string, token?: string) =>
        Effect.tap(
          options.claim === undefined ? Effect.succeed(LAUNCH) : options.claim(token),
          (answer) =>
            Effect.sync(() => {
              if (
                answer !== undefined &&
                "line" in answer &&
                answer.line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH
              ) {
                service.held.add(answer.line.id);
              }
            }),
        ),
      lineStep: () => Effect.succeed(true),
      settleLine: (_deviceId: string, id: string, exitCode?: number, unstarted?: string) =>
        Effect.andThen(
          Effect.sleep(service.settleTakes),
          Effect.sync(() => {
            if (service.refusing > 0) {
              service.refusing -= 1;
              service.refused.push(id);

              return false;
            }

            service.held.delete(id);
            settled.push({
              id,
              ...(exitCode === undefined ? undefined : { exitCode }),
              ...(unstarted === undefined ? undefined : { unstarted }),
            });

            return true;
          }),
        ),
      requests: () => Effect.never,
      claimRequest: () => Effect.succeed({ claimed: false as const }),
      answerRequest: () => Effect.succeed(true),
    };

    const services = Layer.mergeAll(
      spawner.layer,
      NodePath.layer,
      disk.layer,
      fakeHttpClientLayer(() => Promise.reject(new Error("this test fetches no tool"))),
      Layer.succeed(
        Environment,
        ConfigProvider.fromEnvRecord({ HOME, SHELL: "/bin/bash", SSH_AUTH_SOCK: SSH_AGENT }),
      ),
      Layer.succeed(Reporter, {
        report: (line, attributes) => reported.push({ line, attributes }),
      }),
      Layer.succeed(LocalAgentPlatform, {
        launch: ({ node, env }) => ({ command: node, args: [], env }),
        tools: {
          node: RUNNER,
          claude: CLIS.paths.claude,
          codex: CLIS.paths.codex,
          cursorSdk: CLIS.paths.cursor,
        },
        clis: fakeClis(ready),
        runnerBundle: "/opt/agent/agent-runner/agent-runner.mjs",
        runnerEnv: {},
        tempFolder: MACHINE_TEMP,
        deviceName: "Studio",
        deviceMachine: {},
        devicePlatform: DEVICE_PLATFORM.DARWIN,
        deviceArch: DEVICE_ARCH.ARM64,
        deviceCapabilities: [],
        worktreeScript: ({ branch }) => {
          worktreeBranches.push(branch);

          return "exit 0";
        },
        snapshotScript: () => "exit 0",
        isWorktreeOf: () => false,
        repositoryReachedScript: () => REACH_CHECK,
        freshFile: () => Effect.void,
      }),
    );

    const clock = options.clock ?? (yield* Clock.Clock);

    const composer = yield* composeLocalAgents({
      kernel: {
        stateRoot: STATE_ROOT,
        createId: () => `claim-${++minted}`,
      },
      deviceId: "device-1",
      switchedOn: options.switchedOn ?? Stream.make(true),
      client,
      update: options.update,
    }).pipe(Effect.provide(services), Effect.provideService(Clock.Clock, clock));

    yield* composer.lifetime.pipe(Effect.provideService(Clock.Clock, clock));

    return {
      registered,
      beats,
      said,
      spawned: spawner.spawned,
      settled,
      service,
      files,
      reported,
      removed,
      worktreeBranches,
    };
  });

it.effect(
  "a setup whose tools never finish is registered as failed, saying why, once 45 minutes pass",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { registered } = yield* followingDevice((preparing) =>
          Effect.andThen(preparing, Effect.never),
        );

        yield* until(() => registered.some((device) => device.setup === DEVICE_SETUP.PREPARING));
        yield* TestClock.adjust(Duration.minutes(44));
        assert.ok(registered.every((device) => device.setup !== DEVICE_SETUP.FAILED));
        yield* TestClock.adjust(Duration.minutes(1));
        yield* until(() => registered.some((device) => device.setup === DEVICE_SETUP.FAILED));

        assert.equal(
          registered.at(-1)?.setupFailure,
          "Setting up the agents' tools didn't finish in 45 minutes",
        );
      }),
    ),
);

it.effect(
  "a launch whose claim landed but whose answer was lost is claimed again under the same token and launched once",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let landed: string | undefined;
        const claims: (string | undefined)[] = [];

        const { spawned, settled } = yield* followingDevice(() => Effect.void, {
          claim: (token) =>
            Effect.sync(() => {
              claims.push(token);

              if (landed === undefined) {
                landed = token;

                return undefined;
              }

              return token !== undefined && token === landed ? LAUNCH : { claimed: false as const };
            }),
        });

        yield* until(() => claims.length === 1);
        yield* TestClock.adjust(Duration.seconds(2));
        yield* until(() => spawned.some((each) => each.program === RUNNER));
        yield* TestClock.adjust(Duration.seconds(1));
        yield* until(() => settled.some((each) => each.id === LINE_ID));

        assert.equal(claims.length, 2);
        assert.equal(claims[1], claims[0], "the retry is the same claim");
        assert.equal(spawned.filter((each) => each.program === RUNNER).length, 1);
        assert.deepEqual(settled, [{ id: LINE_ID, exitCode: 0 }]);
      }),
    ),
);

it.effect(
  "a launch that read no commit identity still runs the identity step, and where its repository holds none, is not started and runs no agent",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { identity: _carried, ...payload } = LAUNCH.line.payload;
        const unread = { ...LAUNCH, line: { ...LAUNCH.line, payload } };

        const { spawned, settled } = yield* followingDevice(() => Effect.void, {
          claim: () => Effect.succeed(unread),
          identityUnset: true,
        });

        yield* until(() => settled.some((each) => each.id === LINE_ID));
        const step = spawned.find((each) => each.args[1] === CHECKOUT_IDENTITY_KEPT_SCRIPT);

        assert.equal(step?.cwd, LAYOUT.checkoutPath);
        assert.equal(step?.env?.[CHECKOUT_IDENTITY_VARIABLE.EMAIL], undefined);
        assert.deepEqual(settled, [{ id: LINE_ID, exitCode: 1 }]);
        assert.equal(spawned.filter((each) => each.program === RUNNER).length, 0);
      }),
    ),
);

it.effect("a launch whose runner cannot be recorded ends that runner and is not started", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { spawned, settled } = yield* followingDevice(() => Effect.void, {
        recordFails: "PermissionDenied",
        runsUntilSignaled: true,
      });

      yield* until(() => spawned.some((each) => each.program === RUNNER));
      yield* until(() => settled.length > 0);

      assert.deepEqual(settled, [{ id: LINE_ID, exitCode: 1 }]);
      assert.deepEqual(
        spawned.filter((each) => each.program === RUNNER).map((each) => each.ended),
        [{ killSignal: "SIGTERM", forceKillAfterMillis: 3000 }],
      );
    }),
  ),
);

it.effect(
  "a launch that names no start branch makes its worktree at the default branch its line names",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const payload = { ...LAUNCH.line.payload, defaultBranch: "trunk" };
        const named = { ...LAUNCH, line: { ...LAUNCH.line, payload } };

        const { settled, worktreeBranches } = yield* followingDevice(() => Effect.void, {
          claim: () => Effect.succeed(named),
        });

        yield* until(() => worktreeBranches.length > 0);
        yield* TestClock.adjust(Duration.seconds(1));
        yield* until(() => settled.length > 0);

        assert.deepEqual(worktreeBranches, ["trunk"]);
      }),
    ),
);

const beatsOn = (count: number) => TestClock.adjust(Duration.seconds(15 * count));

const NODE = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

const RUNNING = "0.3.0";
const NEWER = "0.4.0";

const newerTarball = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const scratch = yield* temporaryDirectoryScoped("host-tarball-");
  yield* fileSystem.makeDirectory(`${scratch}/vespin-host/bin`, { recursive: true });
  yield* fileSystem.writeFileString(
    `${scratch}/vespin-host/bin/vespin-host`,
    `#!/bin/sh\necho ${NEWER}\n`,
    { mode: 0o755 },
  );
  execFileSync("tar", ["-czf", `${scratch}/vespin-host.tar.gz`, "-C", scratch, "vespin-host"]);
  const archive = readFileSync(`${scratch}/vespin-host.tar.gz`);
  const sha256 = createHash("sha256").update(archive).digest("hex");

  const release: DeviceAgentRelease = {
    version: NEWER,
    sha256: { [HOST_TARGET.LINUX_X64]: sha256, [HOST_TARGET.LINUX_ARM64]: sha256 },
  };

  return { archive, release };
});

const updatingHost = (tarball: Uint8Array<ArrayBuffer>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* temporaryDirectoryScoped("host-releases-");

    for (const version of ["0.2.0", RUNNING]) {
      yield* fileSystem.makeDirectory(`${folder}/versions/${version}/bin`, { recursive: true });
    }

    yield* fileSystem.symlink(`versions/${RUNNING}`, `${folder}/current`);
    const fetched: string[] = [];

    const update = yield* hostUpdate({
      releases: { folder, running: RUNNING },
      version: RUNNING,
      target: HOST_TARGET.LINUX_X64,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          NODE,
          fakeHttpClientLayer((url) => {
            fetched.push(url);

            return new Response(tarball);
          }),
          Layer.succeed(Reporter, { report: () => undefined }),
        ),
      ),
    );

    const current = fileSystem.readLink(`${folder}/current`);

    const versions = Effect.map(fileSystem.readDirectory(`${folder}/versions`), (names) =>
      [...names].sort(),
    );

    return { folder, update, fetched, current, versions };
  });

const untilOnDisk = <E, R>(holds: Effect.Effect<boolean, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    for (let round = 0; round < 50_000; round += 1) {
      if (yield* holds) return;
      yield* Effect.ignore(fileSystem.exists("/"));
    }

    assert.fail("the update never got there");
  });

it.effect(
  "a newer release whose download does not match its SHA-256 has every beat say the update failed and why, leaves the releases as they were, and is fetched again about an hour later",
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const { archive, release } = yield* newerTarball;
      const tampered = Uint8Array.from(archive);
      tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
      const { folder, update, fetched, current, versions } = yield* updatingHost(tampered);

      const { service, said } = yield* followingDevice(() => Effect.void, {
        lines: [],
        update: update.follower,
      });

      service.release = release;
      yield* untilOnDisk(Effect.map(update.follower.beating, (now) => now !== undefined));
      yield* beatsOn(1);

      assert.deepEqual(said.at(-1), {
        update: HOST_UPDATE.FAILED,
        updateFailure: `the ${NEWER} download did not match its SHA-256`,
      });
      assert.equal(yield* current, `versions/${RUNNING}`);
      assert.deepEqual(yield* versions, ["0.2.0", RUNNING]);
      assert.deepEqual([...(yield* fileSystem.readDirectory(folder))].sort(), [
        "current",
        "versions",
      ]);

      yield* TestClock.adjust(Duration.minutes(75));
      yield* untilOnDisk(Effect.sync(() => fetched.length === 2));
    }).pipe(Effect.scoped, Effect.provide(NODE)),
);

it.effect(
  "a files line is settled 0 where its file was written under the agent's own places, and 1 where its path names a place outside them",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const filesAt = (id: string, path: string): DeviceAgentLine => ({
          id,
          agentId: AGENT_ID,
          seq: 1,
          kind: DEVICE_AGENT_LINE_KIND.FILES,
          payload: { files: [{ path, mode: 0o644, contents: "JVBERi0xLjc=" }] },
        });

        const settledOf = (line: DeviceAgentLine) =>
          Effect.scoped(
            Effect.gen(function* () {
              const { settled } = yield* followingDevice(() => Effect.void, {
                lines: [line],
                claim: () => Effect.succeed({ line }),
              });

              yield* until(() => settled.length > 0);

              return settled;
            }),
          );

        const inside = yield* settledOf(
          filesAt(LINE_ID, `${LAYOUT.attachments}/description/spec.pdf`),
        );

        const outside = yield* settledOf(filesAt(GONE_LINE_ID, "/etc/spec.pdf"));

        assert.deepEqual(inside, [{ id: LINE_ID, exitCode: 0 }]);
        assert.deepEqual(outside, [{ id: GONE_LINE_ID, exitCode: 1 }]);
      }).pipe(Effect.provide(NODE)),
    ),
);

it.effect(
  "a discard that cannot read one of the agent's worktrees removes nothing and says why",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const discard: DeviceAgentLine = {
          id: LINE_ID,
          agentId: AGENT_ID,
          seq: 1,
          kind: DEVICE_AGENT_LINE_KIND.DISCARD,
          payload: {},
        };

        const { settled, removed, reported } = yield* followingDevice(() => Effect.void, {
          lines: [discard],
          claim: () => Effect.succeed({ line: discard }),
          worktreeUnreadable: true,
        });

        yield* until(() => settled.length > 0);

        assert.deepEqual(removed, []);
        assert.deepEqual(
          reported.map((each) => each.attributes),
          [{ reason: "PermissionDenied" }],
        );
      }).pipe(Effect.provide(NODE)),
    ),
);

it.effect(
  "a discard whose folder cannot be removed is reported with the cause's kind, and one whose folder is already gone is forgotten without a report",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const discard: DeviceAgentLine = {
          id: LINE_ID,
          agentId: AGENT_ID,
          seq: 1,
          kind: DEVICE_AGENT_LINE_KIND.DISCARD,
          payload: {},
        };

        const discardedWith = (removeFails: "Busy" | "NotFound") =>
          Effect.scoped(
            Effect.gen(function* () {
              const device = yield* followingDevice(() => Effect.void, {
                lines: [discard],
                claim: () => Effect.succeed({ line: discard }),
                removeFails,
              });

              yield* until(() => device.settled.length > 0);

              return device;
            }),
          );

        const busy = yield* discardedWith("Busy");
        const gone = yield* discardedWith("NotFound");

        assert.deepEqual(busy.reported, [
          {
            line: `a local agent's folder could not be removed: ${AGENT_ID}`,
            attributes: { reason: "Busy" },
          },
        ]);
        assert.deepEqual(gone.reported, []);
        const owned = `${STATE_ROOT}/owned-agents/${AGENT_ID}`;
        assert.ok(gone.removed.includes(owned));
        assert.ok(!busy.removed.includes(owned));
      }).pipe(Effect.provide(NODE)),
    ),
);
