import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "@effect/vitest";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { getTestDB, openAccount, openTaskAgent, startTask } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  type CommandAsk,
  type CommandRun,
  SANDBOX_STATUS,
  type SandboxStatus,
} from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { DateTime, Effect, Layer, Redacted, Result } from "effect";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { AgentImage } from "../coder-host/agent-image.js";
import { AgentSandbox, agentSandboxLayer } from "./agent-sandbox.js";
import { KEPT_RUN_ACTIONS, RUN_ACTION_LOG } from "./run-action-log.js";
import { TMUX_EXIT } from "./tmux.js";

const SESSION = "wrun_fixture";

const FIXTURE_IMAGE = fixtureAgentImage();

const SANDBOX = "agent-sandbox-fixture";
const STARTED_AT = 1_000;
const RUNNING_SESSION = "sbx_session_fixture";
const SHELL = "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d";
const REPOSITORY = "Acme/Relay";
const MEMBER_TOKEN = "member-token-fixture";

const ran = (exitCode: number, stdout = ""): CommandRun => ({ exitCode, stdout, stderr: "" });

function standing(
  status: SandboxStatus | undefined,
  shells: readonly string[] = [],
  listExit = 0,
  shellCheckExit: number = TMUX_EXIT.NO_SESSION,
) {
  const sandbox = memorySandbox({
    run: ({ ask }) => {
      const scriptAt = ask.args.indexOf("-c") + 1;
      const tmuxArgs = ask.args.slice(scriptAt + 2);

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
    Layer.mergeAll(
      LOCAL_AGENT_ENVIRONMENT,
      Layer.succeed(AgentImage, FIXTURE_IMAGE),
      sandbox.layer,
    ),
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

const GIT_CONFIG = "/vercel/.config/vespin/github.gitconfig";
const GH_TOKEN = "/vercel/.config/vespin/github-token";

function writtenFiles(api: ReturnType<typeof standing>) {
  const decoder = new TextDecoder();

  return Object.fromEntries(
    api.state.files.map(({ file }) => [file.path, decoder.decode(file.contents)]),
  );
}

it.layer(getTestDB())("a coding agent's sandbox", (it) => {
  it.effect(
    "an installation's token is written for the terminal's gh, and as a git header on all of github.com",
    () =>
      Effect.gen(function* () {
        const api = standing(SANDBOX_STATUS.RUNNING);

        yield* Effect.flatMap(AgentSandbox, (sandbox) =>
          sandbox.setCredential(SESSION_RUNNING, {
            token: Redacted.make("ghs_fixture"),
            fullName: REPOSITORY,
            access: { kind: GITHUB_ACCESS.APP },
          }),
        ).pipe(Effect.provide(api.layer));

        const basic = Buffer.from("x-access-token:ghs_fixture").toString("base64");
        assert.deepEqual(writtenFiles(api), {
          [GH_TOKEN]: "ghs_fixture",
          [GIT_CONFIG]: `[http "https://github.com/"]\n\textraheader = Authorization: Basic ${basic}\n`,
        });
      }),
  );

  it.effect("a member's own token is held to the repository's git address under their login", () =>
    Effect.gen(function* () {
      const api = standing(SANDBOX_STATUS.RUNNING);

      yield* Effect.flatMap(AgentSandbox, (sandbox) =>
        sandbox.setCredential(SESSION_RUNNING, {
          token: Redacted.make(MEMBER_TOKEN),
          fullName: REPOSITORY,
          access: {
            kind: GITHUB_ACCESS.TOKEN,
            githubLogin: "octo-member",
            githubUserId: "4242",
            markInvalid: Effect.void,
          },
        }),
      ).pipe(Effect.provide(api.layer));

      const basic = Buffer.from(`octo-member:${MEMBER_TOKEN}`).toString("base64");
      assert.equal(
        writtenFiles(api)[GIT_CONFIG],
        `[http "https://github.com/${REPOSITORY}.git"]\n\textraheader = Authorization: Basic ${basic}\n`,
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
          task.workspaceId,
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
    "a run action started before the deploy is still stopped, and its exit read, through its own files",
    (t) =>
      Effect.gen(function* () {
        const root = yield* Effect.promise(() => temporaryDirectory(t, "run-actions-"));
        const userId = yield* openAccount;
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
        const session = "wrun_pre_deploy";

        const sandbox = memorySandbox({ run: ({ ask }) => ranHere(root, ask) });
        sandbox.stand({ name: SANDBOX, status: SANDBOX_STATUS.RUNNING });
        yield* adoptedSessionSandbox(
          { sessionId: session, agentId, recordedAt: yield* DateTime.nowAsDate },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
        );

        const layer = Layer.provide(
          agentSandboxLayer,
          Layer.mergeAll(
            LOCAL_AGENT_ENVIRONMENT,
            Layer.succeed(AgentImage, FIXTURE_IMAGE),
            sandbox.layer,
          ),
        );

        const read = Effect.flatMap(AgentSandbox, (agent) =>
          agent.output(session, SHELL, undefined),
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
            agent.stop(session, SHELL),
          );

          assert.ok(Result.isSuccess(stopped));

          assert.deepEqual(yield* read, {
            running: false,
            exited: { code: STOPPED_BY_TERM },
          });
        }).pipe(Effect.provide(layer), Effect.ensuring(startedBeforeDeploy(root, SHELL)));
      }),
  );
});
