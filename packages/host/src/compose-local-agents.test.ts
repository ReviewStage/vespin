/**
 * compose-local-agents.test.ts -- the follower as the operating system sees it run agents straight on the box: a device registered as direct, signed in to nothing, getting ready while it fetches its CLIs and ready to take an agent only once it has them, or why it could not have them, an agent launched on the box with a GitHub token from the service in gh's config in its home, and a launch whose claim's answer was lost claimed again and launched once.
 *
 * The follower runs over a scripted spawner, a file system that holds
 * nothing but what a test names, and a fake service that hands one launch line and a new GitHub
 * token at each ask, answers each claim as a test says, its first answer
 * lost where it says, and whose beat answers the launches it holds the
 * device to, on the test's clock. The device beats on time whatever an
 * answer sets off, a settle slower than a beat and a beat never answered
 * among it, and converges to that answer on every beat: a launch it runs
 * nothing for is settled, again where the settle was not taken, a runner
 * whose launch is no longer named is stopped as a stop line stops it, its
 * process group killed, and neither a launch claimed after the beat was
 * sent nor one still starting is touched; and a runner's GitHub token is renewed by its age on the wall
 * clock. An agent on its starter's own token is handed no token and launches
 * on the box's own sign-in, checked first, or is settled unstarted for that
 * reason where it does not reach its repository. A host updating itself (`daemon/host-update.ts`) runs on the
 * machine's own file system and processes in a releases folder of its own,
 * its release's tarball answered in place of GitHub, and switches only
 * once the device is idle. Synthetic ids and tokens throughout.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { DeviceAgentClaimedLine, DeviceAgentDevice, DeviceAgentUpdate } from "@repo/features";
import { CHECKOUT_IDENTITY_SCRIPT } from "@repo/features/checkout-identity";
import { CHECKOUT_RESTORE_SCRIPT } from "@repo/features/checkout-restore";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_ARCH,
  DEVICE_PLATFORM,
  type DeviceAgentLine,
  type DeviceAgentRelease,
  deviceAgentAttachmentsFolder,
  deviceAgentLayoutIn,
  deviceAgentsFolder,
  deviceAgentTempFolder,
  HOST_UPDATE,
} from "@repo/features/device-agent-wire";
import { HOST_TARGET } from "@repo/features/host-release";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Clock, ConfigProvider, Deferred, Duration, Effect, Layer, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import { systemError } from "effect/PlatformError";
import { TestClock } from "effect/testing";
import { composeLocalAgents, type LocalAgentsUpdate } from "./compose-local-agents.js";
import { hostUpdate } from "./daemon/host-update.js";
import { Environment, type LocalAgentClis, LocalAgentPlatform, Reporter } from "./effect/seams.js";
import { fakeClis } from "./testing/fake-clis.js";
import { memoryFileSystem } from "./testing/memory-file-system.js";
import { type Script, scriptedSpawner } from "./testing/scripted-spawner.js";

const HOME = "/Users/dev";
const AGENT_ID = "6f1c2a4e-0b7d-4c55-9a3e-2d8f61b0c9a1";
const LINE_ID = "0e9b7c1d-5a2f-4e63-8b40-7c1d2e3f4a5b";

/** A launch the service holds the device to that this run of the follower never claimed. */
const GONE_LINE_ID = "3c5d7e9f-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
const STATE_ROOT = "/Users/dev/Library/Application Support/Vespin";

/** The machine's own temp folder, as the platform hands it. */
const MACHINE_TEMP = "/var/folders/dv/fixture/T";

const LAYOUT = deviceAgentLayoutIn(
  {
    agentsFolder: deviceAgentsFolder(HOME),
    tempFolder: deviceAgentTempFolder(MACHINE_TEMP),
    attachmentsFolder: deviceAgentAttachmentsFolder(STATE_ROOT),
  },
  AGENT_ID,
);

/** The LLM gateway the user's interactive shell holds, beside a variable that is none of it. */
const SHELL_GATEWAY = {
  ANTHROPIC_BASE_URL: "http://127.0.0.1:8317",
  OPENAI_BASE_URL: "http://127.0.0.1:8317/v1",
  OTHER: "not a gateway variable",
};

const SECRET_ENV = { APP_RUNNER_TOKEN: "runner-secret" };

/** The runner's own start on the box, as the platform launches it. */
const RUNNER = "/opt/vespin-host/node/bin/node";
const CLIS = fakeClis();
const IDENTITY = { name: "Ada Lovelace", email: "7001+ada@users.noreply.github.com" };

/** The script that checks the box's own GitHub sign-in reaches a repository, as the test's platform hands it. */
const REACH_CHECK = "reach-check";

/** The host user's SSH agent, a synthetic socket. */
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

/** The clock nudged until the condition holds, as the follower's fibers run up to their next wait. */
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

/**
 * The follower on a host whose agents run straight on the box, with its
 * CLIs ready once `ready` succeeds; one launch line is handed. With what it
 * registered, spawned, settled, and reported.
 */
const followingDevice = (
  ready: LocalAgentClis["ready"],
  options: {
    /** How the service answers each claim of the launch line, by the token it carries; the line with its secrets where not given. */
    readonly claim?: (
      token: string | undefined,
    ) => Effect.Effect<DeviceAgentClaimedLine | { readonly claimed: false } | undefined>;
    /** The lines the service hands, once, after `linesAfter`; the one launch where none are named. */
    readonly lines?: readonly DeviceAgentLine[];
    readonly linesAfter?: Duration.Input;
    /** The runner runs until its process group is killed, rather than ending by itself a second in. */
    readonly runsUntilSignaled?: boolean;
    /** How long making the agent's repository takes, no time where none is named. */
    readonly worktreeTakes?: Duration.Input;
    /** Making the agent's repository fails, as a clone that cannot be fetched does. */
    readonly worktreeFails?: boolean;
    /** The clock the follower reads, the test's own where none is named. */
    readonly clock?: Clock.Clock;
    /** The host's update of itself, as a host's daemon hands it. */
    readonly update?: LocalAgentsUpdate;
    /** How long making a folder in the agent's own takes, as a files line's write makes one, none where none is named. */
    readonly writingTakes?: Duration.Input;
    /** The box's own GitHub sign-in does not reach the repository, as a box signed in to nothing does. */
    readonly signInUnreached?: boolean;
    /** The agent's worktree stands from an earlier turn. */
    readonly worktreeStands?: boolean;
    /** Whether the device's switch is on, as it stands and each time it changes; on where not given. */
    readonly switchedOn?: Stream.Stream<boolean>;
    /** How the restore script exits, as a restore line runs it; well where none is named. */
    readonly restoreExits?: number;
  } = {},
) =>
  Effect.gen(function* () {
    /** Each link made, by its path, to what it leads to. */
    const links = new Map<string, string>();

    const disk = memoryFileSystem({
      exists: (path) =>
        Effect.succeed(options.worktreeStands === true && path === `${LAYOUT.checkoutPath}/.git`),
      makeDirectory: (path) =>
        options.writingTakes !== undefined && path.startsWith(LAYOUT.folder)
          ? Effect.sleep(options.writingTakes)
          : Effect.void,
      // Note that a files line's bytes land nowhere, since only whether the write was made is read.
      writeFile: () => Effect.void,
      symlink: (target, path) => Effect.sync(() => void links.set(path, target)),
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
    let minted = 0;
    const signal = yield* Deferred.make<void>();

    const runner: Script =
      options.runsUntilSignaled === true
        ? // Note that the runner ends as its group is signaled, as the runner on a SIGTERM does.
          {
            exitCode: 143,
            until: Deferred.await(signal),
            killed: Deferred.succeed(signal, undefined),
          }
        : // Note that the runner ends by itself a second in, so the test's end has no runner to wait out.
          { exitCode: 0, after: Duration.seconds(1) };

    const spawner = scriptedSpawner((program, args) => {
      // Note that the user's shell prints its own words ahead of the gateway, as an rc file may.
      if (program === "/bin/bash" && args[1] === "-i")
        return {
          stdout: `welcome back\n--vespin-gateway--${JSON.stringify(SHELL_GATEWAY)}`,
          exitCode: 0,
        };

      if (program === "/bin/bash" && args[0] === "-l")
        return { stdout: "/usr/bin:/bin", exitCode: 0 };

      if (program === "/bin/bash" && args[1] === REACH_CHECK)
        return { exitCode: options.signInUnreached === true ? 128 : 0 };

      if (program === "/bin/bash" && args[1] === CHECKOUT_RESTORE_SCRIPT)
        return { exitCode: options.restoreExits ?? 0 };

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
    /** What each beat said of the host's update, none where it named none. */
    const said: (DeviceAgentUpdate | undefined)[] = [];
    const reported: string[] = [];
    const settled: { id: string; exitCode?: number; unstarted?: string }[] = [];

    /**
     * The service as the test steers it: the launches it holds the device
     * to, which a claim adds and a settle it takes removes; how many settles
     * it refuses next, and the ids of those it refused; how long a settle
     * takes to answer; how long a beat takes to answer, its answer read as
     * it was asked; and the release it names on each beat's answer, where it
     * publishes one newer.
     */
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
              // Note that the service holds the device to its launches alone, as its beat's answer names them.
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
      Layer.succeed(Reporter, { report: (line) => reported.push(line) }),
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
        worktreeScript: () => "exit 0",
        snapshotScript: () => "exit 0",
        repositoryReachedScript: () => REACH_CHECK,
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
    };
  });

it.effect(
  "a device registers on the CLIs it keeps and launches its agent on the box user's own home and GitHub sign-in, checked first with their SSH agent, its commit identity set in its repository, no token written for it, keeping the agent as one it made",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { registered, spawned, files } = yield* followingDevice(() => Effect.void);
        yield* until(() => spawned.some((each) => each.program === RUNNER));

        assert.deepEqual(
          registered.map((each) => ({
            claudeExecutable: each.claudeExecutable,
            codexExecutable: each.codexExecutable,
            cursorSdk: each.cursorSdk,
          })),
          [
            {
              claudeExecutable: CLIS.paths.claude,
              codexExecutable: CLIS.paths.codex,
              cursorSdk: CLIS.paths.cursor,
            },
          ],
        );
        // Note that the uninstall removes the agents this record names, and no other install's.
        assert.ok(
          files.has(`${STATE_ROOT}/owned-agents/${AGENT_ID}`),
          "the launch keeps the agent in the device's record of the agents it made",
        );
        // Note that the box's sign-in is checked before the repository is made, so a sign-in that cannot reach it fails in words of its own.
        const check = spawned.findIndex((each) => each.args[1] === REACH_CHECK);
        assert.equal(spawned[check]?.env?.HOME, HOME);
        assert.equal(spawned[check]?.env?.SSH_AUTH_SOCK, SSH_AGENT);
        assert.ok(check < spawned.findIndex((each) => each.args[1] === "exit 0"));
        // Note that the next daemon's start ends the group a record names, so one that outlived a daemon killed outright runs no longer.
        const group = `${STATE_ROOT}/runner-groups/${AGENT_ID}`;
        yield* until(() => files.has(group));
        assert.equal(
          JSON.parse(files.get(group) ?? "{}").group,
          spawned.findIndex((each) => each.program === RUNNER) + 1,
        );

        // Note that the identity the launch carries is set in the agent's repository, as a cloud checkout sets it, before its runner starts.
        const identity = spawned.findIndex((each) =>
          each.args.some((arg) => arg.includes(CHECKOUT_IDENTITY_SCRIPT)),
        );

        assert.equal(spawned[identity]?.cwd, LAYOUT.checkoutPath);
        assert.equal(spawned[identity]?.env?.HOME, HOME);
        assert.equal(spawned[identity]?.env?.APP_GIT_NAME, IDENTITY.name);
        assert.equal(spawned[identity]?.env?.APP_GIT_EMAIL, IDENTITY.email);
        assert.ok(!spawned[identity]?.args.some((arg) => arg.includes("credential.")));
        assert.ok(identity < spawned.findIndex((each) => each.program === RUNNER));
        const runner = spawned.find((each) => each.program === RUNNER);
        assert.equal(runner?.env?.APP_RUNNER_TOKEN, SECRET_ENV.APP_RUNNER_TOKEN);
        assert.equal(runner?.env?.HOME, HOME);
        assert.equal(runner?.env?.SSH_AUTH_SOCK, SSH_AGENT);
        assert.equal(runner?.env?.GH_CONFIG_DIR, undefined);
        // Note that the runner alone is handed the LLM gateway its user's shell names, and nothing else the shell printed.
        assert.equal(runner?.env?.ANTHROPIC_BASE_URL, SHELL_GATEWAY.ANTHROPIC_BASE_URL);
        assert.equal(runner?.env?.OPENAI_BASE_URL, SHELL_GATEWAY.OPENAI_BASE_URL);
        assert.equal(runner?.env?.OTHER, undefined);
        assert.equal(spawned[identity]?.env?.ANTHROPIC_BASE_URL, undefined);
        assert.deepEqual(
          [...files.keys()].filter(
            (path) => !path.startsWith(`${HOME}/.vespin/`) && !path.startsWith(`${STATE_ROOT}/`),
          ),
          [],
          "nothing is written outside the agents' folders and the host's own state",
        );
        yield* TestClock.adjust(Duration.seconds(1));
        yield* until(() => runner?.ended === "exited");
        assert.ok(!files.has(group), "an ended runner's group is no longer kept");
      }),
    ),
);

it.effect(
  "a launch whose claim landed but whose answer was lost is claimed again under the same token and launched once",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        // Note that the service takes the first claim and keeps its token, but its answer never arrives.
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

/** The clock nudged on by whole beats, so each beat's answer is converged to. */
const beatsOn = (count: number) => TestClock.adjust(Duration.seconds(15 * count));

/** The machine's own file system and processes, which a host's update runs on. */
const NODE = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

/** The version a host runs, and the newer one the service names. */
const RUNNING = "0.3.0";
const NEWER = "0.4.0";

/** The newer release's tarball, as CI packs one: its `vespin-host` command, which answers its version, under one `vespin-host/` folder. */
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

/**
 * A Linux host's update of itself, in a releases folder of the test's own
 * as the account install lays it out: `RUNNING` and an older release under
 * `versions/`, `current` naming `RUNNING`, and GitHub answering the newer
 * release's tarball with the bytes given. With every address it fetched.
 */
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

/** Waits until the condition holds, each round a read of the disk, so the update's own processes and file writes, which wait on no clock, finish meanwhile. */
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

        /** How a follower handed the one line given settles it. */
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
