import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  adoptedSessionSandbox,
  markSessionSnapshotTaking,
  recordSessionSnapshotTaken,
} from "@repo/database/models/agent-session-sandboxes";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import {
  getTestDB,
  openAccount,
  openTaskAgent,
  startTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import {
  type CommandAsk,
  type CommandRun,
  SANDBOX_STATUS,
  Sandbox,
  SandboxRegistry,
  type SandboxService,
  type SandboxStatus,
  SandboxUnavailable,
} from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { sql } from "drizzle-orm";
import { DateTime, Effect, Layer, Option, Redacted, Result } from "effect";
import { SqlClient } from "effect/sql";
import { type TestContext, vi } from "vitest";
import { HostedEnvironment } from "../../environment.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { AgentImage } from "../coder-host/agent-image.js";
import { boxGitCredentialClaims, boxGitCredentialKey } from "../sandbox-git-credential-token.js";
import { AgentSandbox, agentSandboxLayer } from "./agent-sandbox.js";
import { KEPT_RUN_ACTIONS, RUN_ACTION_LOG, readLog } from "./run-action-log.js";
import { TMUX_EXIT } from "./tmux.js";

const SESSION = "wrun_fixture";

const FIXTURE_IMAGE = fixtureAgentImage();

const SANDBOX = "agent-sandbox-fixture";
const STARTED_AT = 1_000;
const RUNNING_SESSION = "sbx_session_fixture";
const SHELL = "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d";
const REPOSITORY = "Acme/Relay";

const run = promisify(execFile);

const ran = (exitCode: number, stdout = ""): CommandRun => ({ exitCode, stdout, stderr: "" });

function setupRanIn(root: string, args: readonly string[]): Promise<CommandRun> {
  const env = {
    PATH: `${join(root, "bin")}:${process.env.PATH ?? ""}`,
    HOME: join(root, "home"),
    GIT_CONFIG_NOSYSTEM: "1",
  };

  return run("bash", [...args], { env }).then(
    (done) => ({ exitCode: 0, stdout: done.stdout, stderr: done.stderr }),
    (failure: { code?: number }) => ({ exitCode: failure.code ?? 1, stdout: "", stderr: "" }),
  );
}

function standing(
  status: SandboxStatus | undefined,
  shells: readonly string[] = [],
  listExit = 0,
  shellCheckExit: number = TMUX_EXIT.NO_SESSION,
  setupRoot?: string,
  environment = LOCAL_AGENT_ENVIRONMENT,
) {
  const sandbox = memorySandbox({
    run: ({ ask }) => {
      const scriptAt = ask.args.indexOf("-c") + 1;
      const tmuxArgs = ask.args.slice(scriptAt + 2);

      if (ask.args[scriptAt + 1] === "github-setup") {
        return setupRoot === undefined ? ran(0) : setupRanIn(setupRoot, ask.args);
      }

      if (tmuxArgs.length === 0) return ran(listExit, shells.join("\n"));

      if (tmuxArgs[0] === "new-session") return ran(0);
      const named = tmuxArgs.some((arg) => arg.startsWith(`=terminal-${SHELL}`));

      if (ask.args[scriptAt]?.includes("has-session")) return ran(named ? 0 : shellCheckExit);

      return ran(named ? 0 : 1);
    },
  });

  if (status !== undefined) {
    sandbox.stand({
      name: SANDBOX,
      status,
      createdAt: STARTED_AT,
      running: RUNNING_SESSION,
      tags: { sessionId: SESSION },
    });
  }

  const layer = Layer.provide(
    agentSandboxLayer,
    Layer.mergeAll(environment, Layer.succeed(AgentImage, FIXTURE_IMAGE), sandbox.layer),
  );

  return { layer, state: sandbox.state, sandbox };
}

function woken(kept: string, runs: string) {
  const sandbox = memorySandbox({
    run: ({ ask }) => {
      if (ask.command === "ls") return ran(0, `${kept}\n`);

      return ask.args.at(-1) === RUN_ACTION_LOG.ROOT ? ran(0, runs) : ran(0);
    },
  });

  const layer = Layer.provide(
    agentSandboxLayer,
    Layer.mergeAll(
      LOCAL_AGENT_ENVIRONMENT,
      Layer.succeed(AgentImage, FIXTURE_IMAGE),
      sandbox.layer,
    ),
  );

  return { layer, sandbox };
}

const SESSION_RUNNING = {
  sessionId: "session-terminal",
  name: SANDBOX,
  sandboxSessionId: RUNNING_SESSION,
};

const recordedRunning = Effect.gen(function* () {
  const userId = yield* openAccount;
  const task = yield* startTask(userId, { name: "Teammate invitations" });
  const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
  const sessionId = `wrun_${randomUUID()}`;
  yield* adoptedSessionSandbox(
    { sessionId, agentId, recordedAt: yield* DateTime.nowAsDate },
    { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
  );

  return { sessionId, name: SANDBOX, sandboxSessionId: RUNNING_SESSION };
});

const PRE_DEPLOY_WRAPPER = [
  "dir=$1",
  'kept="$3/$4"',
  "umask 0002",
  'mkdir -p "$3" 2>/dev/null && : > "$kept" 2>/dev/null',
  "stopped=",
  'setsid bash -lc "$2" > "$dir/log" 2>&1 < /dev/null &',
  "child=$!",
  `printf '%s' "$child" > "$dir/pid"`,
  `trap 'stopped=1; kill -TERM "-$child" 2>/dev/null; (sleep 5; kill -KILL "-$child" 2>/dev/null) > /dev/null 2>&1 &' TERM INT HUP`,
  "while :; do",
  '  wait "$child"; status=$?',
  '  kill -0 "$child" 2>/dev/null || break',
  "done",
  '[ -n "$stopped" ] || rm -f "$kept"',
  `printf '%s' "$status" > "$dir/exit"`,
].join("\n");

const PRE_DEPLOY_START = [
  'mkdir -p "$1"',
  `printf 'Dev server' > "$1/title"`,
  'date +%s%N > "$1/started"',
  `cat ${RUN_ACTION_LOG.BOOT_ID} > "$1/boot" 2>/dev/null || : > "$1/boot"`,
  `printf '%s' "$4" > "$1/command"`,
  'sh -c "$5" vespin-run-action "$1" "$2" "$3" "$6" > /dev/null 2>&1 < /dev/null &',
  'while [ ! -f "$1/pid" ]; do sleep 0.05; done',
].join("\n");

const SHELL_TIER_JOB = "jmb2x7k4q0123456789abcdef";

const STOPPED_BY_TERM = 143;

function placedIn(root: string, arg: string): string {
  return arg
    .replaceAll(RUN_ACTION_LOG.ROOT, `${root}/runs`)
    .replaceAll(KEPT_RUN_ACTIONS, `${root}/kept`);
}

function ranHere(root: string, ask: CommandAsk): CommandRun | undefined {
  if (!ask.args.some((arg) => arg.includes(RUN_ACTION_LOG.ROOT))) return undefined;

  const ran = spawnSync(
    ask.command,
    ask.args.map((arg) => placedIn(root, arg)),
    { encoding: "utf8" },
  );

  return { exitCode: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr };
}

function startedBeforeDeploy(root: string, actionId: string) {
  const folder = `${root}/runs/${actionId}`;
  spawnSync("sh", [
    "-c",
    PRE_DEPLOY_START,
    "sh",
    folder,
    "sleep 300",
    `${root}/kept`,
    SHELL_TIER_JOB,
    PRE_DEPLOY_WRAPPER,
    actionId,
  ]);

  return Effect.sync(() =>
    spawnSync("sh", ["-c", 'kill -KILL "-$(cat "$1/pid")" 2>/dev/null', "sh", folder]),
  );
}

const OTHER_RUN = "5d1e2f3a-4b5c-4d6e-8f70-81920a1b2c3d";

const LOCAL_SESSION = "wrun_local_runs";

const READ_SCRIPT_TEXT = readLog(SHELL, undefined).args[1];

const SLEEPER = { command: "sleep", args: ["300"], sudo: false };

function runLaid(root: string, actionId: string, files: Readonly<Record<string, string>>) {
  const folder = `${root}/runs/${actionId}`;
  mkdirSync(folder, { recursive: true });

  for (const [name, text] of Object.entries({
    [RUN_ACTION_LOG.FILE.TITLE]: "Dev server",
    [RUN_ACTION_LOG.FILE.STARTED]: "1",
    ...files,
  })) {
    writeFileSync(`${folder}/${name}`, text);
  }

  return folder;
}

function standingHere(hooks: Parameters<typeof memorySandbox>[0]) {
  const sandbox = memorySandbox(hooks);
  sandbox.stand({ name: SANDBOX, status: SANDBOX_STATUS.RUNNING });

  return sandbox;
}

function servedBy(sandbox: ReturnType<typeof memorySandbox>, service: SandboxService) {
  return Layer.mergeAll(
    Layer.succeed(Sandbox, service),
    Layer.succeed(SandboxRegistry, {
      ...sandbox.registry,
      cloud: () => Effect.succeed(service),
      open: () => Effect.succeed(service),
    }),
  );
}

const onLocalRuns = (
  sandbox: ReturnType<typeof memorySandbox>,
  sandboxes: Layer.Layer<Sandbox | SandboxRegistry> = sandbox.layer,
) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const task = yield* startTask(userId, { name: "Teammate invitations" });
    const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);

    yield* adoptedSessionSandbox(
      { sessionId: LOCAL_SESSION, agentId, recordedAt: yield* DateTime.nowAsDate },
      { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
    );

    return Layer.provide(
      agentSandboxLayer,
      Layer.mergeAll(LOCAL_AGENT_ENVIRONMENT, Layer.succeed(AgentImage, FIXTURE_IMAGE), sandboxes),
    );
  });

const HOME_FILE = {
  GH_LOGIN: "/vercel/.config/vespin/gh-login",
  HELPER: "/vercel/.config/vespin/git-credential",
  BOX_TOKEN: "/vercel/.config/vespin/git-credential-token",
} as const;

const RETIRED = {
  ".config/vespin/github-token": "ghs_retired_fixture",
  ".config/vespin/github.gitconfig": "[http]\n\textraheader = Authorization: Basic fixture\n",
} as const;

const GH_SHIM = "#!/bin/sh\nexit 0\n";

const seededSetupRoot = (t: TestContext) =>
  Effect.promise(async () => {
    const root = await temporaryDirectory(t, "terminal-setup-");
    await mkdir(join(root, "bin"), { recursive: true });
    await writeFile(join(root, "bin", "gh"), GH_SHIM, { mode: 0o755 });

    for (const [path, contents] of Object.entries(RETIRED)) {
      await mkdir(dirname(join(root, "home", path)), { recursive: true });
      await writeFile(join(root, "home", path), contents);
    }

    return root;
  });

const DEPLOYMENT = { ORIGIN: "https://app.test", SECRET: "terminal-secret-fixture" } as const;

const DEPLOYMENT_ENVIRONMENT = Layer.succeed(HostedEnvironment, {
  ...noHostedEnvironment,
  deploymentOrigin: DEPLOYMENT.ORIGIN,
});

function writtenFiles(api: ReturnType<typeof standing>) {
  const decoder = new TextDecoder();

  return Object.fromEntries(
    api.state.files.map(({ file }) => [file.path, decoder.decode(file.contents)]),
  );
}

it.layer(getTestDB())("a coding agent's sandbox", (it) => {
  it.effect(
    "the terminal's gh is signed in with the token, its git asks the service with a token naming this session's box, and the retired token files are gone",
    (t) =>
      Effect.gen(function* () {
        vi.stubEnv("BETTER_AUTH_SECRET", DEPLOYMENT.SECRET);
        const root = yield* seededSetupRoot(t);

        const api = standing(
          SANDBOX_STATUS.RUNNING,
          [],
          0,
          TMUX_EXIT.NO_SESSION,
          root,
          DEPLOYMENT_ENVIRONMENT,
        );

        const running = yield* recordedRunning;

        yield* Effect.flatMap(AgentSandbox, (sandbox) =>
          sandbox.setCredential(running, {
            token: Redacted.make("ghs_fixture"),
            fullName: REPOSITORY,
            access: { kind: GITHUB_ACCESS.APP },
          }),
        ).pipe(Effect.provide(api.layer));

        const files = writtenFiles(api);

        const presented = files[HOME_FILE.BOX_TOKEN]?.match(
          /^Authorization: Bearer (\S+)\n$/u,
        )?.[1];

        const key = Option.getOrThrow(yield* boxGitCredentialKey);

        assert.equal(files[HOME_FILE.GH_LOGIN], "ghs_fixture");
        assert.match(
          files[HOME_FILE.HELPER] ?? "",
          /'https:\/\/app\.test\/api\/agents\/git-credential'/u,
        );
        assert.deepEqual(boxGitCredentialClaims(key, presented ?? ""), {
          session: running.sessionId,
          name: SANDBOX,
          running: RUNNING_SESSION,
        });

        const left = yield* Effect.promise(() =>
          Promise.all(
            Object.keys(RETIRED).map((path) =>
              access(join(root, "home", path)).then(
                () => path,
                () => undefined,
              ),
            ),
          ),
        );

        const helpers = yield* Effect.promise(() =>
          run("git", ["config", "--global", "--get-all", "credential.https://github.com.helper"], {
            env: {
              HOME: join(root, "home"),
              GIT_CONFIG_NOSYSTEM: "1",
              PATH: process.env.PATH ?? "",
            },
          }),
        );

        assert.deepEqual(left, [undefined, undefined]);
        assert.match(
          helpers.stdout,
          /^\ncache --timeout=\d+\n!sh ~\/\.config\/vespin\/git-credential\n$/u,
        );
      }).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs()))),
  );

  it.effect(
    "a renewal while a put-away's snapshot is marked writes nothing, and writes once the put-away is recorded",
    () =>
      Effect.gen(function* () {
        const api = standing(SANDBOX_STATUS.RUNNING);
        const userId = yield* openAccount;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
        const at = yield* DateTime.nowAsDate;
        const taking = { sessionId: SESSION_RUNNING.sessionId, source: "put-away-fixture" };

        yield* adoptedSessionSandbox(
          { sessionId: taking.sessionId, agentId, recordedAt: at },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
        );

        yield* markSessionSnapshotTaking(taking, SANDBOX, at);

        const renewed = Effect.flatMap(AgentSandbox, (sandbox) =>
          sandbox.setCredential(SESSION_RUNNING, {
            token: Redacted.make("ghs_fixture"),
            fullName: REPOSITORY,
            access: { kind: GITHUB_ACCESS.APP },
          }),
        ).pipe(Effect.provide(api.layer));

        const whileTaking = yield* Effect.flip(renewed);
        const writtenWhileTaking = Object.keys(writtenFiles(api));

        yield* recordSessionSnapshotTaken({
          ...taking,
          instanceId: SANDBOX,
          snapshotId: "snap_fixture",
          at,
          expiresAt: undefined,
        });

        yield* renewed;

        assert.deepEqual(
          {
            whileTaking: whileTaking._tag,
            writtenWhileTaking,
            written: Object.keys(writtenFiles(api)).sort(),
          },
          {
            whileTaking: "SandboxEnding",
            writtenWhileTaking: [],
            written: [HOME_FILE.GH_LOGIN],
          },
        );
      }),
  );

  it.effect("a renewal writes its files outside any transaction", () =>
    Effect.gen(function* () {
      const api = standing(SANDBOX_STATUS.RUNNING);
      const running = yield* recordedRunning;
      const inTransaction: boolean[] = [];

      const probed: SandboxService = {
        ...api.sandbox.service,
        writeFiles: (target, files) =>
          Effect.andThen(
            Effect.serviceOption(SqlClient.SqlClient).pipe(
              Effect.flatMap((client) =>
                Option.isNone(client)
                  ? Effect.die("the renewal's write ran with no database")
                  : Effect.serviceOption(client.value.transactionService),
              ),
              Effect.map((transaction) => inTransaction.push(Option.isSome(transaction))),
            ),
            api.sandbox.service.writeFiles(target, files),
          ),
      };

      yield* Effect.flatMap(AgentSandbox, (sandbox) =>
        sandbox.setCredential(running, {
          token: Redacted.make("ghs_fixture"),
          fullName: REPOSITORY,
          access: { kind: GITHUB_ACCESS.APP },
        }),
      ).pipe(
        Effect.provide(
          Layer.provide(
            agentSandboxLayer,
            Layer.mergeAll(
              LOCAL_AGENT_ENVIRONMENT,
              Layer.succeed(AgentImage, FIXTURE_IMAGE),
              Layer.succeed(Sandbox, probed),
              Layer.succeed(SandboxRegistry, sandboxRegistryOver(probed)),
            ),
          ),
        ),
      );

      assert.deepEqual(
        { inTransaction, written: Object.keys(writtenFiles(api)).sort() },
        { inTransaction: [false], written: [HOME_FILE.GH_LOGIN] },
      );
    }),
  );

  it.effect("a running sandbox whose put-away's snapshot is marked reads as stopped", () =>
    Effect.gen(function* () {
      const api = standing(SANDBOX_STATUS.RUNNING);
      const userId = yield* openAccount;
      const task = yield* startTask(userId, { name: "Billing export" });
      const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
      const at = yield* DateTime.nowAsDate;

      yield* adoptedSessionSandbox(
        { sessionId: SESSION, agentId, recordedAt: at },
        { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
      );

      const opened = Effect.flatMap(AgentSandbox, (sandbox) => sandbox.open(SESSION)).pipe(
        Effect.provide(api.layer),
      );

      const before = (yield* opened).state;
      yield* markSessionSnapshotTaking(
        { sessionId: SESSION, source: "put-away-fixture" },
        SANDBOX,
        at,
      );

      assert.deepEqual(
        { before, marked: (yield* opened).state },
        { before: SANDBOX_STATE.RUNNING, marked: SANDBOX_STATE.STOPPED },
      );
    }),
  );

  it.effect.each([
    ["no run of it left", "wrun_woken_unrun", () => ""],
    [
      "its ended run left from before the stop",
      "wrun_woken_ended",
      (id: string) => `${id} 1 ${btoa("Dev server")} ended\n`,
    ],
  ] as const)(
    "a woken sandbox runs again the run action that was running when it stopped, and nothing else, with %s",
    ([, session, left]) =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
        yield* setRunActions(
          yield* workspaceDb(userId, task.workspaceId, WORKSPACE_ROLE.OWNER),
          "acme/api",
          [
            { label: "Dev server", command: "pnpm dev:cloud" },
            { label: "Seed", command: "pnpm db:seed" },
          ],
          yield* DateTime.nowAsDate,
        );
        const [devServer] = yield* readRunActions(task.workspaceId, "acme/api");
        assert.ok(devServer !== undefined);

        const { layer, sandbox } = woken(devServer.id, left(devServer.id));
        sandbox.stand({ name: SANDBOX, status: SANDBOX_STATUS.STOPPED });
        yield* adoptedSessionSandbox(
          { sessionId: session, agentId, recordedAt: yield* DateTime.nowAsDate },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
        );

        yield* Effect.flatMap(AgentSandbox, (agent) => agent.resume(session)).pipe(
          Effect.provide(layer),
        );

        const asked = sandbox.state.commands.map((each) => each.ask.args.join(" "));
        assert.deepEqual(
          sandbox.state.commands
            .filter((each) => each.detached)
            .map((each) => each.ask.args.join(" ")),
          asked.filter((each) => each.includes("pnpm dev:cloud")),
        );
        assert.equal(asked.filter((each) => each.includes("pnpm dev:cloud")).length, 1);
        assert.equal(asked.filter((each) => each.includes("pnpm db:seed")).length, 0);
        assert.equal(asked.filter((each) => each.includes("vespin-setup")).length, 0);
      }),
  );

  it.effect(
    "a woken sandbox runs each repository's kept run action in that repository's folder",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
        const now = yield* DateTime.nowAsDate;
        yield* Database.use((db) =>
          db.execute(
            sql`insert into agent_repository (agent_id, position, repository) values (${agentId}, 1, 'Acme/Web')`,
          ),
        );

        const kept = yield* Effect.forEach(["acme/api", "acme/web"], (repository) =>
          Effect.gen(function* () {
            yield* setRunActions(
              yield* workspaceDb(userId, task.workspaceId, WORKSPACE_ROLE.OWNER),
              repository,
              [{ label: "Dev server", command: `serve ${repository}` }],
              now,
            );
            const [action] = yield* readRunActions(task.workspaceId, repository);
            assert.ok(action !== undefined);

            return action.id;
          }),
        );

        const { layer, sandbox } = woken(kept.join("\n"), "");
        sandbox.stand({ name: SANDBOX, status: SANDBOX_STATUS.STOPPED });
        yield* adoptedSessionSandbox(
          { sessionId: "wrun_woken_repositories", agentId, recordedAt: now },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
        );

        yield* Effect.flatMap(AgentSandbox, (agent) =>
          agent.resume("wrun_woken_repositories"),
        ).pipe(Effect.provide(layer));

        assert.deepEqual(
          sandbox.state.commands
            .filter((each) => each.detached)
            .map(({ ask }) => [ask.args.find((arg) => arg.startsWith("serve ")), ask.cwd])
            .toSorted(),
          [
            ["serve acme/api", "/workspace/repository"],
            ["serve acme/web", "/workspace/acme/web"],
          ],
        );
      }),
  );

  it.effect(
    "a run action started before the deploy is still stopped, and its exit read, through its own files",
    (t) =>
      Effect.gen(function* () {
        const root = yield* Effect.promise(() => temporaryDirectory(t, "run-actions-"));
        const layer = yield* onLocalRuns(standingHere({ run: ({ ask }) => ranHere(root, ask) }));

        const read = Effect.flatMap(AgentSandbox, (agent) =>
          agent.output(LOCAL_SESSION, SHELL, undefined),
        ).pipe(
          Effect.map((answer) =>
            Result.isSuccess(answer)
              ? { running: answer.success.running, exited: answer.success.exited }
              : answer.failure,
          ),
        );

        yield* Effect.gen(function* () {
          assert.deepEqual(yield* read, { running: true, exited: undefined });

          const stopped = yield* Effect.flatMap(AgentSandbox, (agent) =>
            agent.stop(LOCAL_SESSION, SHELL),
          );

          assert.ok(Result.isSuccess(stopped));

          assert.deepEqual(yield* read, {
            running: false,
            exited: { code: STOPPED_BY_TERM },
          });
        }).pipe(Effect.provide(layer), Effect.ensuring(startedBeforeDeploy(root, SHELL)));
      }),
  );
  it.effect(
    "a run action's last bytes are read when its command ends between the read and its exit",
    (t) =>
      Effect.gen(function* () {
        const root = yield* Effect.promise(() => temporaryDirectory(t, "run-actions-"));
        const ending = { done: false };

        const sandbox = standingHere({
          run: ({ ask }) => {
            const answered = ranHere(root, ask);

            if (ask.args[1] === READ_SCRIPT_TEXT && !ending.done) {
              ending.done = true;
              const folder = `${root}/runs/${SHELL}`;
              appendFileSync(`${folder}/${RUN_ACTION_LOG.FILE.LOG}`, "last\n");
              writeFileSync(`${folder}/${RUN_ACTION_LOG.FILE.EXIT}`, "0");
              const native = sandbox.state.commands.find((each) => each.detached);

              if (native !== undefined) native.exit = 0;
            }

            return answered;
          },
        });

        const layer = yield* onLocalRuns(sandbox);
        const commandId = yield* sandbox.service.start(SANDBOX, SLEEPER);
        runLaid(root, SHELL, {
          [RUN_ACTION_LOG.FILE.COMMAND]: commandId,
          [RUN_ACTION_LOG.FILE.LOG]: "first\n",
        });

        const answer = yield* Effect.flatMap(AgentSandbox, (agent) =>
          agent.output(LOCAL_SESSION, SHELL, undefined),
        ).pipe(Effect.provide(layer));

        const read = Result.getOrThrow(answer);

        assert.deepEqual(
          { data: Buffer.from(read.data, "base64").toString("utf8"), running: read.running },
          { data: "first\nlast\n", running: false },
        );
      }),
  );

  it.effect("a run action is stopped though another run's command cannot be read", (t) =>
    Effect.gen(function* () {
      const root = yield* Effect.promise(() => temporaryDirectory(t, "run-actions-"));

      const sandbox = standingHere({ run: ({ ask }) => ranHere(root, ask) });
      const commandId = yield* sandbox.service.start(SANDBOX, SLEEPER);

      const unreadable: SandboxService = {
        ...sandbox.service,
        commandExit: (target, id, within) =>
          id === commandId
            ? Effect.fail(new SandboxUnavailable({}))
            : sandbox.service.commandExit(target, id, within),
      };

      const layer = yield* onLocalRuns(sandbox, servedBy(sandbox, unreadable));
      runLaid(root, SHELL, { [RUN_ACTION_LOG.FILE.EXIT]: "0" });
      runLaid(root, OTHER_RUN, { [RUN_ACTION_LOG.FILE.COMMAND]: commandId });

      const stopped = yield* Effect.flatMap(AgentSandbox, (agent) =>
        agent.stop(LOCAL_SESSION, SHELL),
      ).pipe(Effect.provide(layer));

      assert.ok(Result.isSuccess(stopped));
    }),
  );
});
