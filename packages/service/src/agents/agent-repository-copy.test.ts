import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentRepositoryHead } from "@repo/database/models/agent-repositories";
import { agentSandboxHeld } from "@repo/database/models/agent-sandbox-holds";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import { setRepositorySetup } from "@repo/database/models/workspace-sandbox-script-store";
import { agentTable } from "@repo/database/schemas/agent";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
  registerRepositories,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Logger, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { pastCredentialFolder, readiesCredentialFolder } from "../testing/credential-folder.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  memberRepositoryJson,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import {
  AgentRepositoryCopies,
  agentCopyEnded,
  agentCopyPolled,
  agentCopyStarted,
  agentRepositoryCopyStarted,
} from "./agent-repository-copy.js";
import { recordedSandboxOpen } from "./sandbox-use.js";

const SESSION = "sbs_copy_fixture";

const SANDBOX_NAME = "agent-sandbox-copy-fixture";

const recordedSandbox = (agentId: string) =>
  adoptedSessionSandbox(
    { sessionId: SESSION, agentId, recordedAt: new Date(0) },
    { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX_NAME },
  );

it.layer(getTestDB())("an agent's background repository copy", (it) => {
  it.effect(
    "holds its sandbox from its ask to its end, copies only what its disk lacks under a credential file of its own run, written from env and never argv, ends once the copy says it is done, and empties that file as it ends",
    () =>
      Effect.gen(function* () {
        const id = randomInt(100_000, 1_000_000_000);

        const installation: InstallationFixture = {
          id,
          login: "Acme",
          accountId: id + 1,
          repositories: [
            { owner: "Acme", name: "Relay" },
            { owner: "Acme", name: "Monolith" },
          ],
        };

        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const reads = ["acme/monolith\nlanded\n\0done"];

        let swapStays = true;

        const sandbox = memorySandbox({
          run: (command) => {
            if (swapStays && readiesCredentialFolder(command.ask)) {
              return { exitCode: 97, stdout: "", stderr: "swap is still on" };
            }

            const { args } = pastCredentialFolder(command.ask);

            if (args[2] === "progress") {
              return { exitCode: 0, stdout: reads.shift() ?? "", stderr: "" };
            }

            return args[1]?.includes("/.git") === true
              ? { exitCode: 0, stdout: "/workspace/acme/relay\n", stderr: "" }
              : undefined;
          },
        });

        yield* recordedSandbox(manager.id);
        sandbox.stand({ name: SANDBOX_NAME });

        const services = Layer.mergeAll(
          sandbox.layer,
          githubReaching([installation]).layer,
          LOCAL_AGENT_ENVIRONMENT,
        );

        const runFolder = "/tmp/vespin-copies/run-1";

        const credentials =
          "/run/vespin/credentials/agent/vespin-copies/run-1/credentials.gitconfig";

        const stagedPath = "/dev/shm/vespin-copies-staged/run-1/credentials.gitconfig";

        const held = Effect.flatMap(Clock.currentTimeMillis, (now) =>
          agentSandboxHeld(SANDBOX_NAME, new Date(now)),
        );

        yield* recordedSandboxOpen(manager.id, SANDBOX_NAME);
        assert.equal(yield* held, false);
        yield* agentRepositoryCopyStarted(manager.id, owner, SESSION).pipe(
          Effect.provideService(AgentRepositoryCopies, {
            inBackground: true,
            started: () => Effect.succeed(true),
          }),
          Effect.provide(sandbox.layer),
        );

        assert.equal(yield* held, true);

        const starting = agentCopyStarted(manager.id, owner, SESSION, "run-1").pipe(
          Effect.provide(services),
        );

        const refused = yield* Effect.flip(starting);
        assert.equal(refused._tag, "SandboxUnavailable");
        assert.deepEqual(sandbox.state.files, []);
        swapStays = false;
        const started = yield* starting;
        assert.ok(started !== null);
        assert.deepEqual(
          started.copies.map((copy) => copy.folder),
          ["acme/monolith"],
        );

        const credentialWrites = () =>
          sandbox.state.commands.filter(
            ({ ask }) =>
              pastCredentialFolder(ask).command === "sudo" &&
              readiesCredentialFolder(ask) &&
              ask.args.includes(runFolder),
          );

        const stagedCredentials = () =>
          sandbox.state.files.filter(({ file }) => file.path === stagedPath);

        const [written] = credentialWrites();
        const [staged] = stagedCredentials();
        assert.equal(staged?.file.mode, 0o600);
        assert.match(
          new TextDecoder().decode(staged?.file.contents),
          /^\[http "https:\/\/github\.com\/Acme\/Monolith\.git"\]\n\textraheader =\n\textraheader = Authorization: Basic /u,
        );
        assert.ok(written?.ask.args.every((arg) => !arg.includes("Authorization")));
        assert.equal(written?.ask.env, undefined);
        const detached = sandbox.state.commands.find((each) => each.detached);
        assert.equal(detached?.ask.env?.GIT_CONFIG_VALUE_0, credentials);
        assert.ok(detached !== undefined && "user" in detached.ask);
        assert.equal(detached.ask.user, "agent");
        assert.equal(
          sandbox.state.sent.some((line) => line.includes("Authorization")),
          false,
        );

        const polled = yield* agentCopyPolled(started).pipe(Effect.provide(services));
        yield* agentCopyEnded(polled).pipe(Effect.provide(services));

        assert.equal(polled.done, true);
        assert.equal(stagedCredentials().length, 1);
        assert.equal(credentialWrites().length, 2);
        assert.match(
          credentialWrites().at(-1)?.ask.args.join(" ") ?? "",
          /rm -f -- "\$run\/credentials\.gitconfig" "\$credentials\/credentials\.gitconfig"/u,
        );
        assert.equal(yield* held, false);
      }),
  );

  it.effect("a copy that neither lands a repository nor grows on disk ends", () =>
    Effect.gen(function* () {
      const id = randomInt(100_000, 1_000_000_000);

      const installation: InstallationFixture = {
        id,
        login: "Acme",
        accountId: id + 1,
        repositories: [{ owner: "Acme", name: "Monolith" }],
      };

      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspaceId, installation);
      const manager = yield* openManagerAgent(owner, workspaceId);

      const sandbox = memorySandbox({
        run: (command) =>
          pastCredentialFolder(command.ask).args[2] === "progress"
            ? { exitCode: 0, stdout: "copying-kib 40\0", stderr: "" }
            : undefined,
      });

      yield* recordedSandbox(manager.id);
      sandbox.stand({ name: SANDBOX_NAME });

      const services = Layer.mergeAll(
        sandbox.layer,
        githubReaching([installation]).layer,
        LOCAL_AGENT_ENVIRONMENT,
      );

      const started = yield* agentCopyStarted(manager.id, owner, SESSION, "run-1").pipe(
        Effect.provide(services),
      );

      assert.ok(started !== null);

      yield* TestClock.adjust(Duration.minutes(14));
      const grown = yield* agentCopyPolled(started).pipe(Effect.provide(services));
      yield* TestClock.adjust(Duration.minutes(15));
      const stalled = yield* agentCopyPolled(grown).pipe(Effect.provide(services));

      assert.deepEqual([grown.done, stalled.done], [false, true]);
    }),
  );

  it.effect("a repository it could not copy is logged in git's words with no credential", () =>
    Effect.gen(function* () {
      const id = randomInt(100_000, 1_000_000_000);
      const secret = "hunter2-clone-pass";
      const logged: string[] = [];

      const installation: InstallationFixture = {
        id,
        login: "Acme",
        accountId: id + 1,
        repositories: [{ owner: "Acme", name: "Monolith" }],
      };

      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspaceId, installation);
      const manager = yield* openManagerAgent(owner, workspaceId);

      const sandbox = memorySandbox({
        run: (command) =>
          pastCredentialFolder(command.ask).args[2] === "progress"
            ? {
                exitCode: 0,
                stdout: `acme/monolith\nfailed\nfatal: unable to access 'https://oauth2:${secret}@github.com/Acme/Monolith.git/'\n\0done`,
                stderr: "",
              }
            : undefined,
      });

      yield* recordedSandbox(manager.id);
      sandbox.stand({ name: SANDBOX_NAME });

      const services = Layer.mergeAll(
        sandbox.layer,
        githubReaching([installation]).layer,
        LOCAL_AGENT_ENVIRONMENT,
        Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]),
      );

      const started = yield* agentCopyStarted(manager.id, owner, SESSION, "run-1").pipe(
        Effect.provide(services),
      );

      assert.ok(started !== null);
      yield* agentCopyPolled(started).pipe(Effect.provide(services));

      const failure = logged.find((line) => line.includes("could not copy acme/monolith"));
      assert.ok(failure?.includes("fatal: unable to access"));
      assert.equal(
        logged.some((line) => line.includes(secret)),
        false,
      );
    }),
  );

  it.effect("a copy that says it is done without saying how a repository went logs it", () =>
    Effect.gen(function* () {
      const id = randomInt(100_000, 1_000_000_000);
      const logged: string[] = [];

      const installation: InstallationFixture = {
        id,
        login: "Acme",
        accountId: id + 1,
        repositories: [{ owner: "Acme", name: "Monolith" }],
      };

      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspaceId, installation);
      const manager = yield* openManagerAgent(owner, workspaceId);

      const sandbox = memorySandbox({
        run: (command) =>
          pastCredentialFolder(command.ask).args[2] === "progress"
            ? { exitCode: 0, stdout: "copying-kib 0\0done", stderr: "" }
            : undefined,
      });

      yield* recordedSandbox(manager.id);
      sandbox.stand({ name: SANDBOX_NAME });

      const services = Layer.mergeAll(
        sandbox.layer,
        githubReaching([installation]).layer,
        LOCAL_AGENT_ENVIRONMENT,
        Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]),
      );

      const started = yield* agentCopyStarted(manager.id, owner, SESSION, "run-1").pipe(
        Effect.provide(services),
      );

      assert.ok(started !== null);
      const polled = yield* agentCopyPolled(started).pipe(Effect.provide(services));

      expect({
        done: polled.done,
        unsaid: logged.filter((line) => line.includes("ended without copying acme/monolith")),
      }).toEqual({
        done: true,
        unsaid: [
          "an agent's repository copy ended without copying acme/monolith: the copy finished without saying how it went",
        ],
      });
    }),
  );

  it.effect("a coding agent leaves its own repository to its open and copies the rest", () =>
    Effect.gen(function* () {
      const id = randomInt(100_000, 1_000_000_000);

      const installation: InstallationFixture = {
        id,
        login: "Acme",
        accountId: id + 1,
        repositories: [
          { owner: "Acme", name: "Relay" },
          { owner: "Acme", name: "Monolith" },
        ],
      };

      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspaceId, installation);

      const started = yield* createAgent(owner, {
        taskId: null,
        workspaceId,
        idempotencyKey: `copy-${id}`,
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: "Acme/Relay",
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      });

      const coder = Option.getOrThrow(started).agent;
      const sandbox = memorySandbox({ run: () => undefined });
      yield* recordedSandbox(coder.id);
      sandbox.stand({ name: SANDBOX_NAME });

      const copy = yield* agentCopyStarted(coder.id, owner, SESSION, "run-1").pipe(
        Effect.provide(
          Layer.mergeAll(
            sandbox.layer,
            githubReaching([installation]).layer,
            LOCAL_AGENT_ENVIRONMENT,
          ),
        ),
      );

      assert.ok(copy !== null);
      assert.deepEqual(
        copy.copies.map((each) => each.folder),
        ["acme/monolith"],
      );
    }),
  );
});

it.layer(getTestDB())("a cloud coding agent's background repository copy", (it) => {
  it.effect(
    "copies the agent's own repository first, on its start branch, into the working folder that has no checkout yet",
    () =>
      Effect.gen(function* () {
        const id = randomInt(100_000, 1_000_000_000);

        const installation: InstallationFixture = {
          id,
          login: "Acme",
          accountId: id + 1,
          repositories: [
            { owner: "Acme", name: "Monolith" },
            { owner: "Acme", name: "Api" },
          ],
        };

        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ startBranch: "agent/work" })
            .where(eq(agentTable.id, agentId)),
        );

        const sandbox = memorySandbox({
          run: (command) =>
            pastCredentialFolder(command.ask).args[1]?.includes("/.git") === true
              ? { exitCode: 0, stdout: "checkout-awaited\n", stderr: "" }
              : undefined,
        });

        yield* recordedSandbox(agentId);
        sandbox.stand({ name: SANDBOX_NAME });

        const started = yield* agentCopyStarted(agentId, owner, SESSION, "run-1").pipe(
          Effect.provide(
            Layer.mergeAll(
              sandbox.layer,
              githubReaching([installation]).layer,
              LOCAL_AGENT_ENVIRONMENT,
            ),
          ),
        );

        expect(
          started?.copies.map(({ folder, branch, checkout }) => ({ folder, branch, checkout })),
        ).toEqual([
          {
            folder: "acme/api",
            branch: "agent/work",
            checkout: { into: "repository", recordedAs: "acme/api", fallback: "main" },
          },
          { folder: "acme/monolith", branch: "main", checkout: undefined },
        ]);
      }),
  );

  it.effect(
    "copies the one repository of an agent in none into the folder it already works in, and marks no repository the workspace does not connect",
    () =>
      Effect.gen(function* () {
        const id = randomInt(100_000, 1_000_000_000);

        const installation: InstallationFixture = {
          id,
          login: "Acme",
          accountId: id + 1,
          repositories: [{ owner: "Acme", name: "Api" }],
        };

        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ repository: null, cwd: "/workspace/acme/api" })
            .where(eq(agentTable.id, agentId)),
        );

        const sandbox = memorySandbox({
          run: (command) =>
            pastCredentialFolder(command.ask).args[1]?.includes("/.git") === true
              ? { exitCode: 0, stdout: "checkout-awaited\n", stderr: "" }
              : undefined,
        });

        const managed = yield* workspaceDb(owner, workspaceId, WORKSPACE_ROLE.OWNER);

        yield* registerRepositories("Acme/Disconnected");
        yield* setRepositorySetup(
          managed,
          "Acme/Disconnected",
          REPOSITORY_SCRIPT_KIND.SETUP,
          "true",
          new Date(0),
        );

        yield* recordedSandbox(agentId);
        sandbox.stand({ name: SANDBOX_NAME });

        const started = yield* agentCopyStarted(agentId, owner, SESSION, "run-1").pipe(
          Effect.provide(
            Layer.mergeAll(
              sandbox.layer,
              githubReaching([installation]).layer,
              LOCAL_AGENT_ENVIRONMENT,
            ),
          ),
        );

        expect(started?.copies.map(({ folder, checkout }) => [folder, checkout?.into])).toEqual([
          ["acme/api", "acme/api"],
        ]);
        expect(sandbox.state.commands.flatMap((each) => each.ask.args).join(" ")).not.toContain(
          "disconnected",
        );
      }),
  );

  it.effect(
    "copies a renamed repository once, into the working folder, though the workspace lists it under its new name",
    () =>
      Effect.gen(function* () {
        const id = randomInt(100_000, 1_000_000_000);

        const installation: InstallationFixture = {
          id,
          login: "Acme",
          accountId: id + 1,
          repositories: [{ owner: "Acme", name: "Api" }],
        };

        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ repository: "acme/old-api" })
            .where(eq(agentTable.id, agentId)),
        );

        const sandbox = memorySandbox({
          run: (command) =>
            pastCredentialFolder(command.ask).args[1]?.includes("/.git") === true
              ? { exitCode: 0, stdout: "checkout-awaited\n", stderr: "" }
              : undefined,
        });

        yield* recordedSandbox(agentId);
        sandbox.stand({ name: SANDBOX_NAME });

        const github = githubReaching([installation], undefined, {}, (sent) =>
          new URL(sent.url).pathname.toLowerCase() === "/repos/acme/old-api"
            ? Response.json(memberRepositoryJson({ owner: "Acme", name: "Api" }, true))
            : undefined,
        );

        const started = yield* agentCopyStarted(agentId, owner, SESSION, "run-1").pipe(
          Effect.provide(Layer.mergeAll(sandbox.layer, github.layer, LOCAL_AGENT_ENVIRONMENT)),
        );

        expect(started?.copies.map(({ folder, checkout }) => ({ folder, checkout }))).toEqual([
          {
            folder: "acme/api",
            checkout: { into: "repository", recordedAs: "acme/old-api", fallback: "main" },
          },
        ]);
      }),
  );
});

it.layer(getTestDB())("a cloud coding agent's unreachable repository", (it) => {
  it.effect("marks every repository no copy reaches as failed, so nothing waits for it", () =>
    Effect.gen(function* () {
      const id = randomInt(100_000, 1_000_000_000);

      const installation: InstallationFixture = {
        id,
        login: "Acme",
        accountId: id + 1,
        repositories: [{ owner: "Acme", name: "Monolith" }],
      };

      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspaceId, installation);
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
      yield* recordAgentRepositoryHead(owner, agentId, "Acme/Monolith", "agent/work");
      yield* recordAgentRepositoryHead(owner, agentId, "Acme/Gone", "agent/work");

      const sandbox = memorySandbox({
        run: (command) =>
          pastCredentialFolder(command.ask).args[1]?.includes("/.git") === true &&
          !pastCredentialFolder(command.ask).args.includes("failed")
            ? { exitCode: 0, stdout: "checkout-awaited\n", stderr: "" }
            : undefined,
      });

      yield* recordedSandbox(agentId);
      sandbox.stand({ name: SANDBOX_NAME });

      const started = yield* agentCopyStarted(agentId, owner, SESSION, "run-1").pipe(
        Effect.provide(
          Layer.mergeAll(
            sandbox.layer,
            githubReaching([installation]).layer,
            LOCAL_AGENT_ENVIRONMENT,
          ),
        ),
      );

      expect({
        copied: started?.copies.map(({ folder }) => folder),
        marked: sandbox.state.commands
          .flatMap((each) => each.ask.args)
          .filter((arg) => arg.startsWith("/workspace/.agent/")),
      }).toEqual({
        copied: ["acme/monolith"],
        marked: ["/workspace/.agent/checkout-failed", "/workspace/.agent/copy-failed/acme/gone"],
      });
    }),
  );
});
