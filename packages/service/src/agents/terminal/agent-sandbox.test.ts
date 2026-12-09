import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { it } from "@effect/vitest";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import {
  readRunActions,
  setRunActions,
} from "@repo/database/models/workspace-sandbox-script-store";
import { getTestDB, openAccount, openTaskAgent, startTask } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { type CommandRun, SANDBOX_STATUS, type SandboxStatus } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { DateTime, Effect, Layer, Option, Redacted } from "effect";
import { type TestContext, vi } from "vitest";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { AgentImage } from "../coder-host/agent-image.js";
import { boxGitCredentialClaims, boxGitCredentialKey } from "../sandbox-git-credential-token.js";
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
        vi.stubEnv("APP_DEPLOYMENT_ORIGIN", DEPLOYMENT.ORIGIN);
        vi.stubEnv("BETTER_AUTH_SECRET", DEPLOYMENT.SECRET);
        const root = yield* seededSetupRoot(t);
        const api = standing(SANDBOX_STATUS.RUNNING, [], 0, TMUX_EXIT.NO_SESSION, root);

        yield* Effect.flatMap(AgentSandbox, (sandbox) =>
          sandbox.setCredential(SESSION_RUNNING, {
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
          session: SESSION_RUNNING.sessionId,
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
