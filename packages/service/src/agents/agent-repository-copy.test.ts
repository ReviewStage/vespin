import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { agentSandboxHeld } from "@repo/database/models/agent-sandbox-holds";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import { readFirewallClones } from "@repo/database/models/sandbox-firewall-store";
import { SANDBOX_PROVIDER } from "@repo/database/schemas/agent-session-sandbox";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { Clock, Effect, Layer, Option } from "effect";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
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
    { provider: SANDBOX_PROVIDER.VERCEL, instanceId: SANDBOX_NAME },
  );

it.layer(getTestDB())("an agent's background repository copy", (it) => {
  it.effect(
    "holds its sandbox from its ask to its end, copies only what its disk lacks, ends once the copy says it is done, and takes its credentials off its firewall as it ends",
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

        const sandbox = memorySandbox({
          run: (command) => {
            if (command.ask.args[2] === "progress") {
              return { exitCode: 0, stdout: reads.shift() ?? "", stderr: "" };
            }

            return command.ask.args[1]?.includes("/.git") === true
              ? { exitCode: 0, stdout: "/workspace/acme/relay\n", stderr: "" }
              : undefined;
          },
        });

        yield* recordedSandbox(manager.id);
        const place = sandbox.stand({ name: SANDBOX_NAME });

        const services = Layer.mergeAll(
          sandbox.layer,
          githubReaching([installation]).layer,
          LOCAL_AGENT_ENVIRONMENT,
        );

        const firewall = { userId: owner, sandboxSessionId: place.running };

        const held = Effect.flatMap(Clock.currentTimeMillis, (now) =>
          agentSandboxHeld(place.name, new Date(now)),
        );

        yield* recordedSandboxOpen(manager.id, place.name);
        assert.equal(yield* held, false);
        yield* agentRepositoryCopyStarted(manager.id, owner, SESSION).pipe(
          Effect.provideService(AgentRepositoryCopies, { started: () => Effect.succeed(true) }),
        );

        assert.equal(yield* held, true);

        const started = yield* agentCopyStarted(manager.id, owner, SESSION, "run-1").pipe(
          Effect.provide(services),
        );

        assert.ok(started !== null);
        assert.deepEqual(
          started.copies.map((copy) => copy.folder),
          ["acme/monolith"],
        );
        assert.ok((yield* readFirewallClones(firewall)) !== undefined);

        const polled = yield* agentCopyPolled(started).pipe(Effect.provide(services));
        yield* agentCopyEnded(polled).pipe(Effect.provide(services));

        assert.equal(polled.done, true);
        assert.equal(yield* readFirewallClones(firewall), undefined);
        assert.equal(yield* held, false);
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
