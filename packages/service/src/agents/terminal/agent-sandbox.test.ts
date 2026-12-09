import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  adoptedSessionSandbox,
  markSessionSnapshotTaking,
  recordSessionSnapshotTaken,
} from "@repo/database/models/agent-session-sandboxes";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { getTestDB, openAccount, openTaskAgent, startTask } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import {
  type CommandRun,
  SANDBOX_STATUS,
  Sandbox,
  SandboxRegistry,
  type SandboxService,
  type SandboxStatus,
} from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, sandboxRegistryOver } from "@repo/sandbox/testing";
import { DateTime, Effect, Layer, Option, Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { AgentImage } from "../coder-host/agent-image.js";
import { AgentSandbox, agentSandboxLayer } from "./agent-sandbox.js";
import { RUN_ACTION_LOG } from "./run-action-log.js";
import { TMUX_EXIT } from "./tmux.js";

const SESSION = "wrun_fixture";

const FIXTURE_IMAGE = fixtureAgentImage();

const SANDBOX = "agent-sandbox-fixture";
const STARTED_AT = 1_000;
const RUNNING_SESSION = String(STARTED_AT);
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
            written: [GIT_CONFIG, GH_TOKEN].sort(),
          },
        );
      }),
  );

  it.effect("a renewal writes its files outside any transaction", () =>
    Effect.gen(function* () {
      const api = standing(SANDBOX_STATUS.RUNNING);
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
        sandbox.setCredential(SESSION_RUNNING, {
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
        { inTransaction: [false], written: [GIT_CONFIG, GH_TOKEN].sort() },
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
});
