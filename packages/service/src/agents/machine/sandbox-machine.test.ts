import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  realpath,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import {
  forgetSessionSnapshotTaking,
  markSessionSnapshotTaking,
  recordSessionSnapshot,
  settledSessionSandbox,
} from "@repo/database/models/agent-session-sandboxes";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import { recordWorkspaceSeed } from "@repo/database/models/workspace-seeds";
import { sandboxPoolTable } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { temporaryDirectory } from "@repo/runtime/testing";
import { type CommandRun, SANDBOX_IDS, SandboxRegistry } from "@repo/sandbox";
import {
  MEMORY_CALL,
  MEMORY_PROVIDER,
  type MemoryCommand,
  type MemorySandboxHooks,
  memorySandbox,
  sandboxRegistryOver,
} from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import {
  Brand,
  ConfigProvider,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
} from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { HostedEnvironment } from "../../environment.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../../storage/blob-store.js";
import { FIXTURE_BASE_SNAPSHOT, fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { agentUserAsk } from "../../testing/agent-user-command.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { pastCredentialFolder, readiesCredentialFolder } from "../../testing/credential-folder.js";
import {
  connectWorkspaceGitHub,
  GITHUB_FIXTURE_BOT,
  githubReaching,
  type InstallationFixture,
  NO_GITHUB,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { AgentImage } from "../coder-host/agent-image.js";
import { agentRepositoryRead } from "../coder-host/checkout.js";
import { mayTakeAgain } from "../coder-host/runner-failure.js";
import {
  boxGitCredentialClaims,
  boxGitCredentialKey,
  boxGitProxyClaims,
} from "../sandbox-git-credential-token.js";
import type { MachineName, MachinePlace, MachineRunning, SandboxSetup } from "./agent-machine.js";
import { sandboxLifecycle, sandboxMachine } from "./sandbox-machine.js";

const run = promisify(execFile);

const NO_HOSTED = Layer.succeed(HostedEnvironment, noHostedEnvironment);

const OLD_LAYOUT = { cwd: "/workspace/repository", checkoutPath: "/workspace/repository" };

const AGENT_HOME = "/home/agent";

const MEMORY_HOME = "/run/vespin/credentials/agent";

const CREDENTIAL_FOLDER = ".config/vespin";

const TOKEN_NAME = "gh-login";

const TOKENS = ["token-first", "token-second"];

const HOME_FOLDER_FILES = [TOKEN_NAME];

const WAIT_TICKS = 300;

const BOX_WORKSPACE = "/workspace/";

const SUDO_SHIM = [
  "#!/bin/sh",
  "if env | grep -q ^VESPIN_HOME_FILE_; then exit 70; fi",
  'while [ "$#" -gt 0 ]; do',
  '  case "$1" in -n) shift ;; -u) shift 2 ;; *) break ;; esac',
  "done",
  '[ "$1" = chown ] && exit 0',
  'exec "$@"',
].join("\n");

const WAIT_FOR = (mark: string) =>
  `n=0; until [ -e "$SYNC/${mark}" ] || [ "$n" -ge ${WAIT_TICKS} ]; do sleep 0.01; n=$((n + 1)); done`;

const RM_SHIM = [
  "#!/bin/sh",
  'for last in "$@"; do :; done',
  `case "$last" in */${TOKEN_NAME}) ;; *) PATH="$REAL_PATH" exec rm "$@" ;; esac`,
  'mkdir "$SYNC/first" 2>/dev/null && PATH="$REAL_PATH" exec rm "$@"',
  WAIT_FOR("created"),
  'PATH="$REAL_PATH" rm "$@"',
  ': > "$SYNC/removed"',
].join("\n");

const INSTALL_SHIM = [
  "#!/bin/sh",
  'mode="$2"; from="$4"; to="$5"',
  `case "$to" in */${TOKEN_NAME}) ;; *) cat -- "$from" > "$to" && exec chmod "$mode" -- "$to" ;; esac`,
  'if mkdir "$SYNC/installing" 2>/dev/null; then',
  `  cat -- "$from" > "$to"; : > "$SYNC/created"; ${WAIT_FOR("removed")}`,
  '  chmod "$mode" -- "$to"; settled=$?; : > "$SYNC/settled"; exit "$settled"',
  "fi",
  WAIT_FOR("settled"),
  'cat -- "$from" > "$to" && chmod "$mode" -- "$to"',
].join("\n");

const REALPATH_SHIM = [
  "#!/bin/sh",
  'for path in "$@"; do :; done',
  'rest=""',
  'until [ -d "$path" ]; do rest="/$(basename -- "$path")$rest"; path="$(dirname -- "$path")"; done',
  'printf "%s%s\\n" "$(cd -- "$path" && pwd -P)" "$rest"',
].join("\n");

const MV_SHIM = [
  "#!/bin/sh",
  '[ "$1" = -fT ] && shift && set -- -f "$@"',
  'PATH="$REAL_PATH" exec mv "$@"',
].join("\n");

const CHMOD_SHIM = [
  "#!/bin/sh",
  'for last in "$@"; do :; done',
  'case "$last" in */.vespin-home.*) [ -e "$SYNC/kill" ] && mkdir "$SYNC/killed" 2>/dev/null && kill -9 "$PPID" && exit 0 ;; esac',
  'PATH="$REAL_PATH" exec chmod "$@"',
].join("\n");

const SHIMS = {
  sudo: SUDO_SHIM,
  chmod: CHMOD_SHIM,
  rm: RM_SHIM,
  install: INSTALL_SHIM,
  realpath: REALPATH_SHIM,
  mv: MV_SHIM,
};

const commandOf = ({ ask }: MemoryCommand) => pastCredentialFolder(ask).command;

const nameOf = Brand.nominal<MachineName>();

const runningOf = Brand.nominal<MachineRunning>();

const shimmed = async (root: string) => {
  const bin = join(root, "bin");
  await mkdir(bin, { recursive: true });
  await mkdir(join(root, "sync"), { recursive: true });

  for (const [name, script] of Object.entries(SHIMS)) {
    await writeFile(join(bin, name), script);
    await chmod(join(bin, name), 0o755);
  }

  return bin;
};

const SUDO_REFUSED_SHIM = "#!/bin/sh\necho 'mount: permission denied' >&2; exit 1";

function homeSandbox(root: string, bin: string, home: string, refused: boolean) {
  const sandbox = memorySandbox({
    run: async (command) => {
      const ask = refused ? command.ask : pastCredentialFolder(command.ask);
      const { command: shell, args } = ask;

      if (shell !== "bash") return undefined;
      const [, script = "", name = "", staging = "", ...rest] = args;

      for (const { file } of sandbox.state.files.filter((each) =>
        each.file.path.startsWith(`${staging}/`),
      )) {
        await mkdir(dirname(join(root, file.path)), { recursive: true });
        await writeFile(join(root, file.path), file.contents);
      }

      return run(
        "bash",
        [
          "-c",
          script.replaceAll(MEMORY_HOME, home).replaceAll(AGENT_HOME, home),
          name,
          join(root, staging),
          ...rest.map((arg) =>
            arg === MEMORY_HOME ? home : arg.startsWith(BOX_WORKSPACE) ? join(root, arg) : arg,
          ),
        ],
        {
          env: {
            ...process.env,
            ...ask.env,
            PATH: `${bin}:${process.env.PATH ?? ""}`,
            REAL_PATH: process.env.PATH ?? "",
            SYNC: join(root, "sync"),
          },
        },
      ).then(
        (ran) => ({ exitCode: 0, stdout: ran.stdout, stderr: ran.stderr }),
        (failure: { code?: number; stdout?: string; stderr?: string }) => ({
          exitCode: failure.code ?? 1,
          stdout: failure.stdout ?? "",
          stderr: failure.stderr ?? "",
        }),
      );
    },
  });

  return {
    api: sandbox.service,
    standing: sandbox.stand({ name: "home-sandbox" }),
    state: sandbox.state,
  };
}

const homeWriting = (t: Parameters<typeof temporaryDirectory>[0], refused = false) =>
  Effect.gen(function* () {
    const root = yield* Effect.promise(async () => realpath(await temporaryDirectory(t, "home-")));

    const home = join(root, "home", "agent");
    yield* Effect.promise(() => mkdir(home, { recursive: true }));
    const bin = yield* Effect.promise(() => shimmed(root));
    const { api, standing, state } = homeSandbox(root, bin, home, refused);
    const context = yield* Effect.context<DatabaseServices>();

    const lifecycle = sandboxLifecycle(
      Context.add(context, SandboxRegistry, sandboxRegistryOver(api)),
    );

    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    const session = `wrun_${randomUUID()}`;

    yield* Database.use((db) =>
      db.insert(agentSessionSandboxTable).values({
        sessionId: session,
        agentId,
        provider: api.provider,
        instanceId: standing.name,
        recordedAt: new Date(0),
      }),
    );

    const place = {
      machine: AGENT_MACHINE.VERCEL,
      session,
      name: nameOf(standing.name),
      running: runningOf(standing.running),
    };

    return {
      root,
      state,
      session,
      name: standing.name,
      folder: join(home, CREDENTIAL_FOLDER),
      write: (token: string) =>
        Effect.result(
          lifecycle.writeHomeFiles(place, [
            { path: `${CREDENTIAL_FOLDER}/${TOKEN_NAME}`, contents: Redacted.make(token) },
          ]),
        ),
      attach: (name: string, contents: Uint8Array) =>
        Effect.result(
          Effect.flatMap(lifecycle.onSession(session), (on) => on.writeFile({ name, contents })),
        ),
    };
  });

const SANDBOX_HOME = { provider: MEMORY_PROVIDER, namespace: "" };

const RECORDED_AT = new Date("2026-12-09T12:00:00Z");

const forkStanding = (startedFrom: string | undefined, hooks: MemorySandboxHooks = {}) =>
  Effect.gen(function* () {
    const sandboxes = memorySandbox(hooks);
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    const session = `wrun_${randomUUID()}`;
    const standing = sandboxes.stand({ name: `box_${randomUUID()}` });

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          sandboxProvider: MEMORY_PROVIDER,
          startedFrom:
            startedFrom === undefined
              ? null
              : {
                  agentId: randomUUID(),
                  steps: 1,
                  totalSteps: 1,
                  snapshot: startedFrom,
                  snapshotNamespace: "",
                  snapshotProvider: MEMORY_PROVIDER,
                },
        })
        .where(eq(agentTable.id, agentId)),
    );
    yield* settledSessionSandbox(
      { sessionId: session, agentId, recordedAt: RECORDED_AT },
      SANDBOX_HOME,
      Effect.succeed({ ...SANDBOX_HOME, instanceId: standing.name }),
    );

    const context = Context.add(
      yield* Effect.context<DatabaseServices>(),
      SandboxRegistry,
      sandboxes.registry,
    );

    return { sandboxes, userId, agentId, session, standing, context };
  });

it.effect("no file is attached to a sandbox while its snapshot is being taken", (t) =>
  Effect.gen(function* () {
    const { attach, session, name } = yield* homeWriting(t);
    const taking = { sessionId: session, source: randomUUID() };
    yield* markSessionSnapshotTaking(taking, name, new Date());

    const during = yield* attach("notes.txt", Buffer.from("kept"));
    yield* forgetSessionSnapshotTaking(taking);
    const after = yield* attach("notes.txt", Buffer.from("kept"));

    expect([Result.isFailure(during), Result.isSuccess(after)]).toEqual([true, true]);
  }).pipe(Effect.provide(getTestDB())),
);

it.effect(
  "a home file renewed while another renewal removes it still lands whole and private, its contents in no argument, upload, or later command's environment",
  (t) =>
    Effect.gen(function* () {
      const { folder, write, state } = yield* homeWriting(t);

      const written = yield* Effect.all(TOKENS.map(write), { concurrency: "unbounded" });

      const landed = yield* Effect.promise(() => readFile(join(folder, TOKEN_NAME), "utf8"));
      const mode = yield* Effect.promise(() => stat(join(folder, TOKEN_NAME)));
      const left = yield* Effect.promise(() => readdir(folder));

      const args = state.commands.flatMap(({ ask }) => ask.args);

      expect(written.filter(Result.isFailure)).toEqual([]);
      expect(state.files).toEqual([]);
      expect(args.filter((arg) => TOKENS.some((token) => arg.includes(token)))).toEqual([]);
      expect(TOKENS).toContain(landed);
      expect(mode.mode & 0o777).toBe(0o600);
      expect(left.toSorted()).toEqual(HOME_FOLDER_FILES);
    }).pipe(Effect.provide(getTestDB())),
);

it.effect("a home file write killed midway leaves no copy of it once the next write lands", (t) =>
  Effect.gen(function* () {
    const { root, folder, write } = yield* homeWriting(t);
    yield* Effect.promise(() => writeFile(join(root, "sync", "kill"), ""));

    const [token = "", next = ""] = TOKENS;
    const killed = yield* write(token);
    const written = yield* write(next);

    const landed = yield* Effect.promise(() => readFile(join(folder, TOKEN_NAME), "utf8"));
    const left = yield* Effect.promise(() => readdir(folder));

    expect(Result.isFailure(killed)).toBe(true);
    expect(Result.isSuccess(written)).toBe(true);
    expect(landed).toBe(next);
    expect(left.toSorted()).toEqual(HOME_FOLDER_FILES);
  }).pipe(Effect.provide(getTestDB())),
);

it.effect("a box that cannot keep credentials in memory is written none, and says so", (t) =>
  Effect.gen(function* () {
    const { root, folder, write } = yield* homeWriting(t, true);
    yield* Effect.promise(() => writeFile(join(root, "bin", "sudo"), SUDO_REFUSED_SHIM));

    const written = yield* write(TOKENS[0] ?? "");

    expect(Result.isFailure(written) ? written.failure.message : "written").toContain(
      "could not keep credentials in memory",
    );
    expect(existsSync(folder)).toBe(false);
  }).pipe(Effect.provide(getTestDB())),
);

it.effect("a home file write clears the staging an earlier killed write left behind", (t) =>
  Effect.gen(function* () {
    const { root, write } = yield* homeWriting(t);
    const [token = "", next = ""] = TOKENS;
    const stale = join(root, "dev", "shm", "vespin-home-stale");
    yield* Effect.promise(async () => {
      await mkdir(stale, { recursive: true });
      await writeFile(join(stale, "0"), token);
      await utimes(stale, 0, 0);
    });

    const written = yield* write(next);
    const left = yield* Effect.promise(() => readdir(join(root, "dev", "shm")));

    expect(Result.isSuccess(written)).toBe(true);
    expect(left).toEqual([]);
  }).pipe(Effect.provide(getTestDB())),
);

it.effect(
  "an attachment lands in the agent's state folder, linked under its old name, as the agent user writes it",
  (t) =>
    Effect.gen(function* () {
      const { root, attach } = yield* homeWriting(t);
      const contents = new TextEncoder().encode("%PDF-fixture\n");
      yield* Effect.promise(async () => {
        await mkdir(join(root, "workspace", ".luke"), { recursive: true });
        await symlink(".luke", join(root, "workspace", ".agent"));
      });

      const written = yield* attach("plan.pdf", contents);
      const landed = join(root, "workspace", ".agent", "attachments", "plan.pdf");

      expect({
        written: Result.isSuccess(written) ? written.success : written.failure,
        contents: yield* Effect.promise(() => readFile(landed, "utf8")),
        mode: ((yield* Effect.promise(() => stat(landed))).mode & 0o777).toString(8),
      }).toEqual({
        written: "/workspace/.agent/attachments/plan.pdf",
        contents: "%PDF-fixture\n",
        mode: "644",
      });
    }).pipe(Effect.provide(getTestDB())),
);

it.effect(
  "a discarded fork that never put its sandbox away releases the snapshot it started from",
  () =>
    Effect.gen(function* () {
      const startedFrom = `snap_start_${randomUUID()}`;
      const { sandboxes, userId, session, context } = yield* forkStanding(startedFrom);
      const lifecycle = sandboxLifecycle(context);
      const found = yield* lifecycle.findPlace(userId, session);

      assert.ok(Option.isSome(found));
      yield* lifecycle.discard(found.value);

      expect(sandboxes.state.goneSnapshots.has(startedFrom)).toBe(true);
    }).pipe(Effect.provide(getTestDB())),
);

it.effect("a discard keeps the saved snapshot a waiting fork still starts from", () =>
  Effect.gen(function* () {
    const savedAs = `snap_saved_${randomUUID()}`;
    const { sandboxes, userId, session, standing, context } = yield* forkStanding(undefined);
    yield* recordSessionSnapshot(session, standing.name, {
      id: savedAs,
      at: RECORDED_AT,
      expiresAt: undefined,
    });
    yield* forkStanding(savedAs);
    const lifecycle = sandboxLifecycle(context);
    const found = yield* lifecycle.findPlace(userId, session);

    assert.ok(Option.isSome(found));
    yield* lifecycle.discard(found.value);

    expect(sandboxes.state.goneSnapshots.has(savedAs)).toBe(false);
  }).pipe(Effect.provide(Layer.merge(getTestDB(), NO_GITHUB))),
);

const READIED_MARK = "/var/lib/vespin/readied";

const WORKSPACE = "/workspace";

const TARGET_WORKSPACE_CHOWN = `chown agent ${WORKSPACE}`;

const WORKSPACE_REFUSED = {
  exitCode: 1,
  stdout: "",
  stderr: `mkdir: cannot create directory '${WORKSPACE}/repository': Permission denied`,
};

function imageWorkspaceBox() {
  let handed = false;

  return memorySandbox({
    run: (command) => {
      const { ask } = command;

      if (ask.args.some((arg) => arg.includes(READIED_MARK))) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }

      if (ask.command !== "sudo") return undefined;

      if (!ask.args.includes("-u")) {
        if (ask.args.some((arg) => arg.includes(TARGET_WORKSPACE_CHOWN))) handed = true;

        return undefined;
      }

      return ask.cwd === WORKSPACE && !handed ? WORKSPACE_REFUSED : undefined;
    },
  });
}

it.effect(
  "a resumed box that came back without its readied mark lets its agent work in /workspace",
  () =>
    Effect.gen(function* () {
      const sandboxes = imageWorkspaceBox();
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const session = `wrun_${randomUUID()}`;
      const standing = sandboxes.stand({ name: `box_${randomUUID()}` });

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ sandboxProvider: MEMORY_PROVIDER, repository: null })
          .where(eq(agentTable.id, agentId)),
      );
      yield* settledSessionSandbox(
        { sessionId: session, agentId, recordedAt: RECORDED_AT },
        SANDBOX_HOME,
        Effect.succeed({ ...SANDBOX_HOME, instanceId: standing.name }),
      );

      const context = Context.add(
        yield* Effect.context<DatabaseServices>(),
        SandboxRegistry,
        sandboxes.registry,
      );

      const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);
      const found = Option.getOrThrow(yield* machine.findPlace(userId, session));
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      const resumed = yield* machine.resume(found, agent);

      const checkedOut = yield* Effect.exit(
        machine.checkOutMissing(
          resumed.place,
          { userId, conversationId: agent.conversationId },
          agent,
          undefined,
          false,
        ),
      );

      expect(resumed.created).toBe(true);
      expect(checkedOut._tag).toBe("Success");
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          NO_HOSTED,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

it.effect("starts no runner for a launch whose readying failed", () =>
  Effect.gen(function* () {
    const { sandboxes, userId, agentId, session, standing, context } =
      yield* forkStanding(undefined);

    const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);

    const launched = yield* Effect.exit(
      machine.launchRunner(
        {
          machine: AGENT_MACHINE.VERCEL,
          session,
          name: nameOf(standing.name),
          running: runningOf(standing.running),
        },
        {
          env: {},
          userId,
          agentId,
          name: nameOf(standing.name),
          layout: OLD_LAYOUT,
          ready: Effect.fail(new Error("the launch's files could not be written")),
          mark: { firstSequence: 0 },
          firstLines: () => Effect.succeed(undefined),
          abandon: () => Effect.void,
        },
      ),
    );

    expect(launched._tag).toBe("Failure");
    expect(sandboxes.state.commands.filter((each) => commandOf(each) === "node")).toEqual([]);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        getTestDB(),
        NO_GITHUB,
        NO_HOSTED,
        Layer.succeed(AgentImage, fixtureAgentImage()),
      ),
    ),
  ),
);

const BOX_DEPLOYMENT = { ORIGIN: "https://app.test" } as const;

const BOX_ENVIRONMENT = Layer.succeed(HostedEnvironment, {
  ...noHostedEnvironment,
  deploymentOrigin: BOX_DEPLOYMENT.ORIGIN,
});

it.effect(
  "a ComputeSDK launch writes and runs nothing for GitHub, and its runner starts with git pushes sent through the service's proxy and reads asking the service for a read-only token, both under tokens naming its box",
  () =>
    Effect.gen(function* () {
      const { sandboxes, userId, agentId, session, standing, context } =
        yield* forkStanding(undefined);

      const place = {
        machine: AGENT_MACHINE.VERCEL,
        session,
        name: nameOf(standing.name),
        running: runningOf(standing.running),
      };

      const before = [sandboxes.state.commands.length, sandboxes.state.files.length];

      yield* sandboxLifecycle(context).writeGitHubCredentials(
        place,
        Effect.die(new Error("a ComputeSDK launch never waits on a GitHub token")),
      );

      const after = [sandboxes.state.commands.length, sandboxes.state.files.length];

      yield* sandboxMachine((effect) => Effect.runPromise(effect), context).launchRunner(place, {
        env: {},
        userId,
        agentId,
        name: nameOf(standing.name),
        layout: OLD_LAYOUT,
        ready: Effect.succeed("ready"),
        mark: { firstSequence: 0 },
        firstLines: () => Effect.succeed(undefined),
        abandon: () => Effect.void,
      });

      const runner = sandboxes.state.commands.find((each) => commandOf(each) === "node");
      assert.ok(runner !== undefined);
      const env = runner.ask.env ?? {};
      const token = env[RUNNER_ENV.GIT_CREDENTIAL_TOKEN] ?? "";
      const key = Option.getOrThrow(yield* boxGitCredentialKey);
      const proxy = `${BOX_DEPLOYMENT.ORIGIN}/api/sandbox/git-proxy/`;
      const header = env.GIT_CONFIG_VALUE_1 ?? "";
      const proxyToken = header.replace(/^Authorization: Bearer /u, "");
      const box = { session, name: standing.name, running: standing.running };

      expect({
        after,
        git: [env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0, env.GIT_CONFIG_KEY_1],
        readHelper: [env.GIT_CONFIG_KEY_4, env.GIT_CONFIG_VALUE_4?.includes("?access=read")],
        negotiate: [env.GIT_CONFIG_KEY_6, env.GIT_CONFIG_VALUE_6],
        count: env.GIT_CONFIG_COUNT,
        url: env[RUNNER_ENV.GIT_CREDENTIAL_URL],
        claims: [
          boxGitCredentialClaims(key, token),
          boxGitProxyClaims(key, proxyToken),
          boxGitProxyClaims(key, token),
        ],
        inArgs: [token, proxyToken].some((each) =>
          JSON.stringify(sandboxes.state.commands.map((command) => command.ask.args)).includes(
            each,
          ),
        ),
      }).toEqual({
        after: before,
        git: [`url.${proxy}.pushInsteadOf`, "https://github.com/", `http.${proxy}.extraHeader`],
        readHelper: ["credential.https://github.com.helper", true],
        negotiate: ["push.negotiate", "true"],
        count: "8",
        url: `${BOX_DEPLOYMENT.ORIGIN}/api/agents/git-credential`,
        claims: [box, box, undefined],
        inArgs: false,
      });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          BOX_ENVIRONMENT,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

it.effect("a runner whose first lines die is killed rather than left running", () =>
  Effect.gen(function* () {
    const { sandboxes, userId, agentId, session, standing, context } =
      yield* forkStanding(undefined);

    const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);

    const launched = yield* Effect.exit(
      machine.launchRunner(
        {
          machine: AGENT_MACHINE.VERCEL,
          session,
          name: nameOf(standing.name),
          running: runningOf(standing.running),
        },
        {
          env: {},
          userId,
          agentId,
          name: nameOf(standing.name),
          layout: OLD_LAYOUT,
          ready: Effect.succeed("ready"),
          mark: { firstSequence: 0 },
          firstLines: () => Effect.die(new Error("the runner's first lines broke")),
          abandon: () => Effect.void,
        },
      ),
    );

    const runners = sandboxes.state.commands.filter((each) => commandOf(each) === "node");

    expect(launched._tag).toBe("Failure");
    expect(runners.length).toBe(1);
    expect(runners.map((each) => each.exit === null)).toEqual([false]);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        getTestDB(),
        NO_GITHUB,
        NO_HOSTED,
        Layer.succeed(AgentImage, fixtureAgentImage()),
      ),
    ),
  ),
);

it.effect(
  "a launch restarts a box whose swap will not turn off and may be taken again, and a token refresh there only fails",
  () =>
    Effect.gen(function* () {
      const { sandboxes, userId, agentId, session, standing, context } = yield* forkStanding(
        undefined,
        {
          run: ({ ask }) => ({
            exitCode: readiesCredentialFolder(ask) ? 97 : 0,
            stdout: "",
            stderr: "",
          }),
        },
      );

      const place = {
        machine: AGENT_MACHINE.VERCEL,
        session,
        name: nameOf(standing.name),
        running: runningOf(standing.running),
      };

      const restarts = () =>
        sandboxes.state.commands.filter((each) =>
          each.ask.args.some((arg) => arg.includes("systemctl reboot")),
        ).length;

      const refreshed = yield* Effect.flip(
        sandboxLifecycle(context).writeHomeFiles(place, [
          { path: ".codex/auth.json", contents: Redacted.make("made-up") },
        ]),
      );

      const restartsAfterRefresh = restarts();

      const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

      const checkedOut = yield* Effect.flip(
        machine.checkOutMissing(
          place,
          { userId, conversationId: agent.conversationId },
          agent,
          undefined,
          true,
        ),
      );

      const restartsAfterCheckout = restarts();

      const launched = yield* Effect.flip(
        machine.launchRunner(place, {
          env: {},
          userId,
          agentId,
          name: nameOf(standing.name),
          layout: OLD_LAYOUT,
          ready: Effect.succeed("ready"),
          mark: { firstSequence: 0 },
          firstLines: () => Effect.succeed(undefined),
          abandon: () => Effect.void,
        }),
      );

      expect({
        refreshed: [mayTakeAgain(refreshed), restartsAfterRefresh],
        checkedOut: [mayTakeAgain(checkedOut), restartsAfterCheckout],
        launched: [mayTakeAgain(launched), restarts()],
        runners: sandboxes.state.commands.filter((each) => commandOf(each) === "node").length,
      }).toEqual({ refreshed: [true, 0], checkedOut: [true, 1], launched: [true, 2], runners: 0 });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          NO_HOSTED,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

it.effect(
  "a file an agent names by a relative path is read from its repository's folder, though the agent starts above it",
  () =>
    Effect.gen(function* () {
      const { agentId, session, context } = yield* forkStanding(undefined);

      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ cwd: "/workspace", repository: "Acme/Relay" })
          .where(eq(agentTable.id, agentId)),
      );

      const machine = yield* sandboxLifecycle(context).onSession(session);

      expect(yield* machine.checkoutPath).toBe("/workspace/acme/relay");
    }).pipe(Effect.provide(getTestDB())),
);

it.effect("a file under the agent's own home is read as the agent, and no copy is left", (t) =>
  Effect.gen(function* () {
    const folder = yield* Effect.promise(() => temporaryDirectory(t, "agent-read-"));
    const page = join(folder, "proposal.html");
    yield* Effect.promise(() => writeFile(page, "<h1>Proposal</h1>", { mode: 0o600 }));
    const copies = new Set<string>();

    const { sandboxes, session, context } = yield* forkStanding(undefined, {
      run: (command) => {
        const ask = agentUserAsk(command.ask);

        if (ask === undefined) return undefined;
        const ran = spawnSync(ask.command, [...ask.args], { encoding: "utf8" });
        const copy = ask.args.at(-1) ?? "";
        copies.add(copy);

        if (existsSync(copy)) {
          const file = { path: copy, contents: readFileSync(copy), mode: statSync(copy).mode };
          sandboxes.state.files.push({ name: command.name, running: command.running, file });
        }

        return { exitCode: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr };
      },
    });

    const machine = yield* sandboxLifecycle(context).onSession(session);
    const whole = yield* machine.readFile(page, 1024);
    const bounded = yield* machine.readFile(page, 3);
    const missing = yield* machine.readFile(join(folder, "none.html"), 1024);

    expect({
      whole: Buffer.from(whole ?? []).toString(),
      bounded: Buffer.from(bounded ?? []).toString(),
      missing,
      modes: sandboxes.state.files.map(({ file }) => file.mode & 0o777),
      left: [...copies].filter((copy) => existsSync(copy)),
    }).toEqual({
      whole: "<h1>Proposal</h1>",
      bounded: "<h1>",
      missing: undefined,
      modes: [0o644, 0o644],
      left: [],
    });
  }).pipe(Effect.provide(getTestDB())),
);

it.effect(
  "writeFile, renderRecordingGif, and renderComparison stage through presigned GET instead of writeFiles and clean up staged blobs",
  () => {
    const blobs = memoryBlobStore();

    return Effect.gen(function* () {
      const { sandboxes, session, context } = yield* forkStanding(undefined);
      const machine = yield* sandboxLifecycle(context).onSession(session);
      const pdf = new TextEncoder().encode("%PDF-1.7 attachment");
      const clip = new TextEncoder().encode("webm-bytes");

      const writtenPath = yield* machine.writeFile({
        name: "description/att-1.pdf",
        contents: pdf,
      });

      expect(writtenPath).toBe("/workspace/.agent/attachments/description/att-1.pdf");

      yield* machine.renderRecordingGif({
        bytes: clip,
        extension: "webm",
        marks: [],
      });

      yield* machine.renderComparison({
        beforeBytes: clip,
        beforeExtension: "webm",
        beforeMarks: [],
        afterBytes: clip,
        afterExtension: "webm",
        afterMarks: [],
      });

      const fetches = sandboxes.state.commands.filter(
        (each) => each.ask.env?.["VESPIN_FETCH_URL"] !== undefined,
      );

      expect(fetches).toHaveLength(4);
      expect(sandboxes.state.files).toEqual([]);
      expect(blobs.objects.size).toBe(0);

      for (const command of fetches) {
        const url = new URL(command.ask.env?.["VESPIN_FETCH_URL"] ?? "");
        expect(url.pathname.startsWith("/sandbox-fetches/")).toBe(true);
        expect(url.searchParams.get("operation")).toBe(BLOB_STORE_OPERATION.PRESIGN_GET);
        expect(
          sandboxes.state.commands.every((each) =>
            (each.ask.args ?? []).every(
              (arg) => !arg.includes(url.host) && !arg.includes(url.href),
            ),
          ),
        ).toBe(true);
      }
    }).pipe(Effect.provide(Layer.merge(getTestDB(), blobs.layer)));
  },
);

it.effect(
  "writeFile and renderRecordingGif fall back to direct writes when sandbox fetch exits nonzero, and record tombstones if staged blob deletion fails",
  () => {
    const blobs = memoryBlobStore();

    const failingDelete = Layer.effect(
      BlobStore,
      Effect.map(BlobStore, (inner) => ({
        ...inner,
        delete: (pathnames: readonly string[]) =>
          Effect.fail(
            new BlobStoreFailure({
              operation: BLOB_STORE_OPERATION.DELETE,
              reason: BLOB_STORE_FAILURE.REQUEST,
              pathnames,
            }),
          ),
      })),
    ).pipe(Layer.provide(blobs.layer));

    return Effect.gen(function* () {
      const { sandboxes, session, context } = yield* forkStanding(undefined, {
        run: (command) =>
          command.ask.env?.["VESPIN_FETCH_URL"] !== undefined
            ? { exitCode: 1, stdout: "", stderr: "curl failed" }
            : undefined,
      });

      const machine = yield* sandboxLifecycle(context).onSession(session);
      const pdf = new TextEncoder().encode("%PDF-1.7 fallback");
      const clip = new TextEncoder().encode("webm-fallback");

      const writtenPath = yield* machine.writeFile({
        name: "description/att-fallback.pdf",
        contents: pdf,
      });

      expect(writtenPath).toBe("/workspace/.agent/attachments/description/att-fallback.pdf");

      yield* machine.renderRecordingGif({
        bytes: clip,
        extension: "webm",
        marks: [],
      });

      expect(sandboxes.state.files.length).toBe(2);

      const tombstones = yield* Database.use((db) =>
        db.select({ key: attachmentBlobTombstone.key }).from(attachmentBlobTombstone),
      );

      expect(
        tombstones.filter((row) => row.key.startsWith("sandbox-fetches/")).length,
      ).toBeGreaterThanOrEqual(2);
    }).pipe(Effect.provide(Layer.merge(getTestDB(), failingDelete)));
  },
);

const RUNNER_FILE = "agent-runner.mjs";

const runnerOf = (words: string) => [
  { name: RUNNER_FILE, contents: new TextEncoder().encode(words) },
];

const readiedStanding = Effect.gen(function* () {
  const standing = yield* forkStanding(undefined);
  const machine = sandboxMachine((effect) => Effect.runPromise(effect), standing.context);

  const place = {
    machine: AGENT_MACHINE.VERCEL,
    session: standing.session,
    name: nameOf(standing.standing.name),
    running: runningOf(standing.standing.running),
  };

  const launched = (runner: string, at: MachinePlace = place) =>
    machine
      .launchRunner(at, {
        env: {},
        userId: standing.userId,
        agentId: standing.agentId,
        name: nameOf(standing.standing.name),
        layout: OLD_LAYOUT,
        ready: Effect.succeed("ready"),
        mark: { firstSequence: 0 },
        firstLines: () => Effect.succeed(undefined),
        abandon: () => Effect.void,
      })
      .pipe(Effect.provideService(AgentImage, fixtureAgentImage(runnerOf(runner))));

  yield* launched("runner one");

  return { ...standing, machine, launched, since: standing.sandboxes.state.commands.length };
});

it.effect(
  "a resumed box its runner was readied in starts the next runner with nothing run before it",
  () =>
    Effect.gen(function* () {
      const { sandboxes, machine, launched, since, userId, agentId, session } =
        yield* readiedStanding;

      const found = Option.getOrThrow(yield* machine.findPlace(userId, session));
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      const resumed = yield* machine.resume(found, agent);
      yield* launched("runner one", resumed.place);

      expect({
        created: resumed.created,
        commands: sandboxes.state.commands.slice(since).map(commandOf),
      }).toEqual({ created: false, commands: ["node"] });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          NO_HOSTED,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

it.effect(
  "a readied box whose runner changed gets the new runner installed without listing the old one",
  () =>
    Effect.gen(function* () {
      const { sandboxes, launched, since } = yield* readiedStanding;
      const filesBefore = sandboxes.state.files.length;
      yield* launched("runner two");
      const ran = sandboxes.state.commands.slice(since);

      expect({
        listed: ran.some((each) => each.ask.args.includes("sha256sum")),
        installed: ran.some((each) =>
          each.ask.args.some((arg) => arg.includes(`/tmp/agent-runner/${RUNNER_FILE}`)),
        ),
        uploaded: sandboxes.state.files
          .slice(filesBefore)
          .map((each) => new TextDecoder().decode(each.file.contents)),
        last: ran.map(commandOf).at(-1),
      }).toEqual({ listed: false, installed: true, uploaded: ["runner two"], last: "node" });
    }).pipe(Effect.provide(Layer.mergeAll(getTestDB(), NO_GITHUB, NO_HOSTED))),
);

const RUNNER_UPLOAD_PATH = `/tmp/agent-runner/${RUNNER_FILE}`;

const SKILL_FILE = {
  path: "/tmp/agent-installed-skills/skills/notes/SKILL.md",
  contents: new TextEncoder().encode("# Notes"),
  mode: 0o644,
};

const digestsOf = (words: string) =>
  new Map([[RUNNER_FILE, createHash("sha256").update(words).digest("hex")]]);

it.effect.each([
  {
    name: "a new box holding an older runner gets the runner and the skills in one write, its digests never read again",
    digests: digestsOf("runner zero"),
    expected: { written: [RUNNER_UPLOAD_PATH, SKILL_FILE.path], writes: 1, listed: 0 },
  },
  {
    name: "a new box holding no runner gets the runner and the skills in one write, its digests never read again",
    digests: new Map<string, string>(),
    expected: { written: [RUNNER_UPLOAD_PATH, SKILL_FILE.path], writes: 1, listed: 0 },
  },
  {
    name: "a new box holding this deploy's runner gets the skills alone",
    digests: digestsOf("runner one"),
    expected: { written: [SKILL_FILE.path], writes: 1, listed: 0 },
  },
  {
    name: "a box whose runner nothing listed has it listed once before the write",
    digests: undefined,
    expected: { written: [RUNNER_UPLOAD_PATH, SKILL_FILE.path], writes: 1, listed: 1 },
  },
])("$name", ({ digests, expected }) =>
  Effect.gen(function* () {
    const calls = { writes: 0 };

    const { sandboxes, userId, agentId, session, standing, context } = yield* forkStanding(
      undefined,
      {
        refuse: (call) => {
          if (call === MEMORY_CALL.WRITE) calls.writes += 1;

          return undefined;
        },
      },
    );

    yield* sandboxMachine((effect) => Effect.runPromise(effect), context)
      .launchRunner(
        {
          machine: AGENT_MACHINE.VERCEL,
          session,
          name: nameOf(standing.name),
          running: runningOf(standing.running),
        },
        {
          env: {},
          userId,
          agentId,
          name: nameOf(standing.name),
          runnerDigests: digests,
          skills: Effect.succeed([SKILL_FILE]),
          layout: OLD_LAYOUT,
          ready: Effect.succeed("ready"),
          mark: { firstSequence: 0 },
          firstLines: () => Effect.succeed(undefined),
          abandon: () => Effect.void,
        },
      )
      .pipe(Effect.provideService(AgentImage, fixtureAgentImage(runnerOf("runner one"))));

    expect({
      written: sandboxes.state.files.map((each) => each.file.path),
      writes: calls.writes,
      listed: sandboxes.state.commands.filter((each) => each.ask.args.includes("sha256sum")).length,
    }).toEqual(expected);
  }).pipe(Effect.provide(Layer.mergeAll(getTestDB(), NO_GITHUB, NO_HOSTED))),
);

const CHECKOUT_CONFIG = "/workspace/repository/.git/config";

const checkoutProbed = (
  commands: readonly { readonly ask: { readonly args: readonly string[] } }[],
) => commands.some((each) => each.ask.args.includes(CHECKOUT_CONFIG));

const CHECKOUT_GIT = "/workspace/repository/.git";

const checkoutStanding = (cloned: boolean) =>
  Effect.gen(function* () {
    const id = randomInt(100_000, 1_000_000_000);

    const installation: InstallationFixture = {
      id,
      login: "Acme",
      accountId: id + 1,
      repositories: [{ owner: "Acme", name: "Api" }],
    };

    const box = { identified: false, cloned, setUps: 0 };

    const sandboxes = memorySandbox({
      run: ({ ask }) => {
        if (ask.args.includes(CHECKOUT_CONFIG) && ask.command === "git") {
          return { exitCode: box.identified ? 0 : 1, stdout: "", stderr: "" };
        }

        if (ask.command === "test" && ask.args.includes(CHECKOUT_GIT)) {
          return { exitCode: box.cloned ? 0 : 1, stdout: "", stderr: "" };
        }

        if (ask.args.includes("clone")) box.cloned = true;

        if (ask.args.some((arg) => arg.includes("user.email"))) box.identified = true;

        return undefined;
      },
    });

    const userId = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(userId);
    yield* connectWorkspaceGitHub(workspaceId, installation);
    const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
    const session = `wrun_${randomUUID()}`;
    const standing = sandboxes.stand({ name: `box_${randomUUID()}` });

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({ sandboxProvider: MEMORY_PROVIDER })
        .where(eq(agentTable.id, agentId)),
    );
    yield* settledSessionSandbox(
      { sessionId: session, agentId, recordedAt: RECORDED_AT },
      SANDBOX_HOME,
      Effect.succeed({ ...SANDBOX_HOME, instanceId: standing.name }),
    );

    const context = Context.add(
      yield* Effect.context<DatabaseServices>(),
      SandboxRegistry,
      sandboxes.registry,
    );

    const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);
    const github = githubReaching([installation]).layer;

    const relaunched = Effect.gen(function* () {
      const found = Option.getOrThrow(yield* machine.findPlace(userId, session));
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      const resumed = yield* machine.resume(found, agent);
      const since = sandboxes.state.commands.length;

      yield* machine
        .checkOutMissing(
          resumed.place,
          { userId, conversationId: agent.conversationId },
          agent,
          Effect.sync(() => {
            box.setUps += 1;

            return undefined;
          }),
          false,
        )
        .pipe(Effect.provide(github));

      return {
        created: resumed.created,
        probed: checkoutProbed(sandboxes.state.commands.slice(since)),
        cloned: sandboxes.state.commands
          .slice(since)
          .some((each) => each.ask.args.includes("clone")),
        identified: box.identified,
      };
    });

    const readied = machine
      .launchRunner(
        {
          machine: AGENT_MACHINE.VERCEL,
          session,
          name: nameOf(standing.name),
          running: runningOf(standing.running),
        },
        {
          env: {},
          userId,
          agentId,
          name: nameOf(standing.name),
          layout: OLD_LAYOUT,
          ready: Effect.succeed("ready"),
          mark: { firstSequence: 0 },
          firstLines: () => Effect.succeed(undefined),
          abandon: () => Effect.void,
        },
      )
      .pipe(Effect.provideService(AgentImage, fixtureAgentImage(runnerOf("runner one"))));

    return { relaunched, readied, setUps: () => box.setUps };
  });

const unfinishedCheckout = checkoutStanding(true);

it.effect(
  "a resumed box whose checkout an earlier launch finished launches without probing it again",
  () =>
    Effect.gen(function* () {
      const { relaunched } = yield* unfinishedCheckout;
      const first = yield* relaunched;
      const second = yield* relaunched;

      expect({ first, second }).toEqual({
        first: { created: false, probed: true, cloned: false, identified: true },
        second: { created: false, probed: false, cloned: false, identified: true },
      });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          NO_HOSTED,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

it.effect(
  "a resumed box its runner was readied in, with no finished checkout on record, still probes and finishes it",
  () =>
    Effect.gen(function* () {
      const { relaunched, readied } = yield* unfinishedCheckout;
      yield* readied;

      expect(yield* relaunched).toEqual({
        created: false,
        probed: true,
        cloned: false,
        identified: true,
      });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          NO_HOSTED,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

it.effect(
  "a missing checkout whose relaunch could not forget its readied runner is still set up by the next relaunch",
  () =>
    Effect.gen(function* () {
      const { relaunched, setUps } = yield* checkoutStanding(false);

      yield* Database.use((db) =>
        db.execute(
          sql.raw(`
            CREATE FUNCTION readied_unforgotten() RETURNS trigger AS $$
            BEGIN RAISE EXCEPTION 'the store is away'; END;
            $$ LANGUAGE plpgsql`),
        ),
      );
      yield* Database.use((db) =>
        db.execute(
          sql.raw(
            "CREATE TRIGGER readied_unforgotten BEFORE UPDATE OF readied_runner ON agent_session_sandbox FOR EACH ROW WHEN (NEW.readied_runner IS NULL) EXECUTE FUNCTION readied_unforgotten()",
          ),
        ),
      );

      const failed = yield* Effect.exit(relaunched);
      yield* Database.use((db) =>
        db.execute(sql.raw("DROP TRIGGER readied_unforgotten ON agent_session_sandbox")),
      );
      yield* relaunched;

      expect(failed._tag).toBe("Failure");
      expect(setUps()).toBe(1);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          getTestDB(),
          NO_GITHUB,
          NO_HOSTED,
          Layer.succeed(AgentImage, fixtureAgentImage()),
        ),
      ),
    ),
);

const BOOT_SECRET = "runner-secret-fixture";

const setupOf = (folder: string, repository: string, script: string) => ({
  repository,
  folder,
  script,
});

const SETUP_SCRIPTS: SandboxSetup = {
  install: "echo installed",
  repositories: [setupOf("/workspace/repository", "Acme/Api", "echo set up")],
  environment: {},
};

const BOOTED: CommandRun = {
  exitCode: 0,
  stdout: "\nVESPIN_BOOT_MS handover=40 checkout=2100 ready=90\n",
  stderr: "",
};

const freshBoot = (bootstrap: CommandRun, setup = SETUP_SCRIPTS, seed?: string) =>
  Effect.gen(function* () {
    const id = randomInt(100_000, 1_000_000_000);

    const installation: InstallationFixture = {
      id,
      login: "Acme",
      accountId: id + 1,
      repositories: [{ owner: "Acme", name: "Api" }],
    };

    const calls = { writes: 0 };

    const provider = seed === undefined ? MEMORY_PROVIDER : SANDBOX_PROVIDER.INSTABOX;

    const sandboxes = memorySandbox(
      {
        ...(seed === undefined
          ? undefined
          : { pauses: true, fixedLifetime: true, idOf: (label) => `m_${label}` }),
        refuse: (call) => {
          if (call === MEMORY_CALL.WRITE) calls.writes += 1;

          return undefined;
        },
        run: ({ ask }) =>
          ask.args.some((arg) => arg.endsWith("/bootstrap.sh")) ? bootstrap : undefined,
      },
      {
        name: provider,
        ...(seed === undefined
          ? undefined
          : { ids: SANDBOX_IDS.OPAQUE, pausedSavedAfter: Duration.minutes(30) }),
      },
    );

    const userId = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(userId);
    yield* connectWorkspaceGitHub(workspaceId, installation);
    const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
    const session = `wrun_${randomUUID()}`;

    yield* Database.use((db) =>
      db.update(agentTable).set({ sandboxProvider: provider }).where(eq(agentTable.id, agentId)),
    );

    if (seed !== undefined) {
      yield* recordWorkspaceSeed(workspaceId, {
        provider,
        namespace: sandboxes.service.namespace,
        baseSnapshotId: FIXTURE_BASE_SNAPSHOT,
        snapshotId: seed,
        builtAt: yield* DateTime.nowAsDate,
      });
    }

    const context = Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, {
      ...sandboxes.registry,
      open: () => Effect.succeed(sandboxes.service),
    });

    const machine = sandboxMachine((effect) => Effect.runPromise(effect), context);
    const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
    assert.ok(hasRepository(agent));
    const target = { userId, conversationId: agent.conversationId };
    const logged: string[] = [];

    const opened = yield* Effect.gen(function* () {
      const read = yield* agentRepositoryRead(target, agent);

      return yield* Effect.result(
        machine.open(
          {
            session,
            target,
            agent,
            harness: "Claude Code",
            beside: Effect.void,
            repositoryToken: Effect.succeed(read),
            setup: Effect.succeed(setup),
            skills: Effect.succeed([SKILL_FILE]),
          },
          (place) =>
            machine.launchRunner(place.place, {
              env: { SECRET: BOOT_SECRET },
              userId,
              agentId,
              name: place.name,
              layout: OLD_LAYOUT,
              ready: Effect.succeed("ready"),
              mark: { firstSequence: 0 },
              firstLines: () => Effect.succeed(undefined),
              abandon: () => Effect.void,
            }),
        ),
      );
    }).pipe(
      Effect.provide(githubReaching([installation]).layer),
      Effect.provide(
        Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]),
      ),
      Effect.provideService(AgentImage, fixtureAgentImage(runnerOf("runner one"))),
    );

    return { opened, sandboxes, calls, logged };
  });

it.effect(
  "a new repository box boots in one write and one command, then starts its setup and its runner with the runner's secrets in no file and no other command",
  () =>
    Effect.gen(function* () {
      const { opened, sandboxes, calls, logged } = yield* freshBoot(BOOTED);

      const { commands, files } = sandboxes.state;
      const paths = files.map((each) => each.file.path);
      const runner = commands.find((each) => commandOf(each) === "node");

      const elsewhere = JSON.stringify([
        commands.filter((each) => each !== runner).map((each) => each.ask),
        files.map((each) => new TextDecoder().decode(each.file.contents)),
      ]);

      expect(Result.isSuccess(opened)).toBe(true);
      expect({
        writes: calls.writes,
        ran: commands.filter((each) => !each.detached).length,
        started: commands
          .filter((each) => each.detached)
          .map(commandOf)
          .toSorted(),
        standing: sandboxes.state.sandboxes.size,
      }).toEqual({ writes: 1, ran: 1, started: ["bash", "node"], standing: 1 });
      expect(paths).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^\/tmp\/\.vespin-boot-[^/]+\/bootstrap\.sh$/u),
          RUNNER_UPLOAD_PATH,
          SKILL_FILE.path,
          "/tmp/vespin-setup/install.sh",
          "/tmp/vespin-setup/setup-0.sh",
        ]),
      );
      expect(
        files.some(({ file }) => {
          const boot = new TextDecoder().decode(file.contents);

          return boot.includes("own=--global") && boot.includes(GITHUB_FIXTURE_BOT.login);
        }),
      ).toBe(true);
      expect(runner?.ask.env?.SECRET).toBe(BOOT_SECRET);
      expect(
        commands
          .filter(({ ask }) => /Authorization|SECRET/u.test(JSON.stringify(ask.env)))
          .map(({ ask }) => readiesCredentialFolder(ask)),
      ).toEqual([true, true, true]);
      expect(elsewhere).not.toContain(BOOT_SECRET);
      expect(logged).toEqual(
        expect.arrayContaining([
          "launch step workspace handover: 40 ms, done",
          "launch step checkout: 2100 ms, done",
          "launch step ready script: 90 ms, done",
        ]),
      );
    }).pipe(Effect.provide(Layer.merge(getTestDB(), NO_HOSTED))),
);

it.effect(
  "each repository's setup runs in its own folder, one whose copy failed fails at once, and only the failed run again",
  (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "setup-"));

      const { sandboxes } = yield* freshBoot(BOOTED, {
        repositories: [
          setupOf("/workspace/repository", "Acme/Api", "pwd; exit 7"),
          setupOf("/workspace/acme/gone", "Acme/Gone", "pwd"),
          setupOf("/workspace/acme/web", "Acme/Web", "pwd"),
        ],
        environment: {},
      });

      const here = (text: string) =>
        text
          .replaceAll("/workspace", `${root}/workspace`)
          .replaceAll("/tmp/vespin", `${root}/vespin`);

      for (const { file } of sandboxes.state.files) {
        if (!file.path.startsWith("/tmp/vespin-setup/")) continue;
        mkdirSync(dirname(here(file.path)), { recursive: true });
        writeFileSync(here(file.path), file.contents);
      }

      for (const folder of ["/workspace/repository", "/workspace/acme/web"]) {
        mkdirSync(`${here(folder)}/.git`, { recursive: true });
      }

      const failedMark = here("/workspace/.agent/copy-failed/acme/gone");
      mkdirSync(dirname(failedMark), { recursive: true });
      writeFileSync(failedMark, "fatal: not found\n");

      const started = sandboxes.state.commands.find(
        (each) => each.detached && commandOf(each) === "bash",
      );

      const setUp = () => {
        spawnSync(
          "bash",
          (started === undefined ? [] : pastCredentialFolder(started.ask).args).map(here),
          { timeout: 10_000 },
        );

        const results = readdirSync(root)
          .filter((name) => name.startsWith("vespin-setup-results-"))
          .map((name) => join(root, name));

        const exits = results.map((path) => readFileSync(path, "utf8")).join("");

        for (const path of results) rmSync(path);

        return {
          exits,
          log: readFileSync(here("/tmp/vespin-setup.log"), "utf8").replaceAll(root, ""),
        };
      };

      expect(setUp()).toEqual({
        exits: "0 7\n1 1\n2 0\n",
        log: "--- setup script Acme/Api\n/workspace/repository\n--- setup script Acme/Gone\nthe repository was not copied:\nfatal: not found\n--- setup script Acme/Web\n/workspace/acme/web\n--- exit 1\n",
      });
      expect(setUp()).toEqual({
        exits: "0 7\n1 1\n",
        log: "--- setup script Acme/Api\n/workspace/repository\n--- setup script Acme/Gone\nthe repository was not copied:\nfatal: not found\n--- exit 1\n",
      });
    }).pipe(Effect.provide(Layer.merge(getTestDB(), NO_HOSTED))),
);

it.effect("a launch from a workspace's seed refills that seed's pool", () =>
  Effect.gen(function* () {
    const seed = `seed_${randomUUID()}`;
    yield* TestClock.adjust(Duration.hours(1));
    const { opened } = yield* freshBoot(BOOTED, SETUP_SCRIPTS, seed);

    const pooled = yield* Database.use((db) =>
      db.select().from(sandboxPoolTable).where(eq(sandboxPoolTable.snapshotId, seed)),
    );

    expect(Result.isSuccess(opened)).toBe(true);
    expect(pooled).toHaveLength(1);
  }).pipe(
    Effect.provide(Layer.merge(getTestDB(), NO_HOSTED)),
    Effect.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown({ SANDBOX_SEEDED_POOL_SIZE: "1" })),
    ),
  ),
);

it.effect.each([
  { stage: "handover", failure: "SandboxUnavailable" },
  { stage: "checkout", failure: "CheckoutRefused" },
  { stage: "ready", failure: "SandboxUnavailable" },
])(
  "a new box whose bootstrap fails at $stage is deleted as $failure, its runner never started",
  (row) =>
    Effect.gen(function* () {
      const { opened, sandboxes } = yield* freshBoot({
        exitCode: 1,
        stdout: `\nVESPIN_BOOT_MS ${row.stage}=5\nVESPIN_BOOT_FAIL ${row.stage} 128\n`,
        stderr: "fatal: refused",
      });

      expect(Result.isFailure(opened) && opened.failure._tag).toBe(row.failure);
      expect(sandboxes.state.sandboxes.size).toBe(0);
      expect(sandboxes.state.commands.filter((each) => each.detached)).toEqual([]);
    }).pipe(Effect.provide(Layer.merge(getTestDB(), NO_HOSTED))),
);
