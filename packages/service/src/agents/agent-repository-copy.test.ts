import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { createAgent } from "@repo/database/models/agent-store";
import { readFirewallClones } from "@repo/database/models/sandbox-firewall-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect, Exit, Layer, Option } from "effect";
import {
  connectWorkspaceGitHub,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { agentCopyEnded, agentCopyPolled, agentCopyStarted } from "./agent-repository-copy.js";
import { agentSandboxName } from "./agent-sandbox-open.js";
import { agentFirewallSources } from "./coder-host/checkout.js";
import { GITHUB_HOST } from "./sandbox-firewall.js";

const SESSION = "sbs_copy_fixture";

it.layer(getTestDB())("an agent's background repository copy", (it) => {
  it.effect(
    "copies only what its disk lacks, ends once the copy says it is done, and takes its credentials off its firewall as it ends",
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

        const place = sandbox.stand({ name: agentSandboxName(SESSION) });

        const services = Layer.mergeAll(
          sandbox.layer,
          githubReaching([installation]).layer,
          LOCAL_AGENT_ENVIRONMENT,
        );

        const firewall = { userId: owner, sandboxSessionId: place.running };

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
      sandbox.stand({ name: agentSandboxName(SESSION) });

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

  it.effect(
    "a VM agent's own repository and its copies ride one GitHub token named for exactly them",
    () =>
      Effect.gen(function* () {
        const id = randomInt(100_000, 1_000_000_000);

        const acme: InstallationFixture = {
          id,
          login: "Acme",
          accountId: id + 1,
          repositories: [
            { owner: "Acme", name: "Relay" },
            { owner: "Acme", name: "Monolith" },
            { owner: "Acme", name: "Extra" },
          ],
        };

        const other: InstallationFixture = {
          id: id + 2,
          login: "Other",
          accountId: id + 3,
          repositories: [{ owner: "Other", name: "Thing" }],
        };

        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectWorkspaceGitHub(workspaceId, acme);
        yield* connectWorkspaceGitHub(workspaceId, other);

        const created = yield* createAgent(owner, {
          taskId: null,
          workspaceId,
          idempotencyKey: `copy-vm-${id}`,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "Acme/Relay",
          extraRepositories: [{ repository: "Acme/Extra" }],
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.DEVICE,
          inVm: true,
        });

        const coder = Option.getOrThrow(created).agent;
        const sandbox = memorySandbox({ run: () => undefined });
        const place = sandbox.stand({ name: agentSandboxName(SESSION) });
        const github = githubReaching([acme, other]);

        const copy = yield* agentCopyStarted(coder.id, owner, SESSION, "run-1").pipe(
          Effect.provide(Layer.mergeAll(sandbox.layer, github.layer, LOCAL_AGENT_ENVIRONMENT)),
        );

        assert.deepEqual(
          copy?.copies.map((each) => each.folder),
          ["acme/extra", "acme/monolith"],
        );

        const named = github.sent
          .filter(handedRepositoryMint)
          .map((sent): { repositories?: readonly string[] } => JSON.parse(sent.body).repositories);

        assert.deepEqual(named, [["Relay", "Extra", "Monolith"]]);
        assert.equal(
          yield* readFirewallClones({ userId: owner, sandboxSessionId: place.running }),
          undefined,
        );

        const hosts = sandbox.state.policies.at(-1)?.policy.hosts ?? {};

        const values = [GITHUB_HOST.GIT, GITHUB_HOST.API].flatMap((host) =>
          (hosts[host] ?? []).map((rule) => {
            assert.equal(rule.path, undefined);

            return rule.set.authorization;
          }),
        );

        assert.equal(values.length, 2);
        assert.equal(new Set(values).size, 1);
      }),
  );

  it.effect(
    "a VM agent whose one GitHub token GitHub refuses still reaches its own repository",
    () =>
      Effect.gen(function* () {
        const id = randomInt(100_000, 1_000_000_000);

        const acme: InstallationFixture = {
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
        yield* connectWorkspaceGitHub(workspaceId, acme);

        const created = yield* createAgent(owner, {
          taskId: null,
          workspaceId,
          idempotencyKey: `copy-vm-refused-${id}`,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "Acme/Relay",
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          machine: AGENT_MACHINE.DEVICE,
          inVm: true,
        });

        const coder = Option.getOrThrow(created).agent;

        const github = githubReaching([acme], undefined, {}, (sent) => {
          const asked: { repositories?: readonly string[] } = sent.url.endsWith("/access_tokens")
            ? JSON.parse(sent.body)
            : {};

          return (asked.repositories?.length ?? 0) > 1
            ? Response.json({ message: "Validation Failed" }, { status: 422 })
            : undefined;
        });

        const sources = yield* agentFirewallSources(
          { userId: owner, conversationId: coder.conversationId },
          coder,
        ).pipe(Effect.provide(Layer.merge(github.layer, LOCAL_AGENT_ENVIRONMENT)));

        assert.equal(sources.github?.fullName, "Acme/Relay");
      }),
  );

  it.effect("a VM Manager whose one GitHub token GitHub refuses fails rather than losing it", () =>
    Effect.gen(function* () {
      const id = randomInt(100_000, 1_000_000_000);

      const acme: InstallationFixture = {
        id,
        login: "Acme",
        accountId: id + 1,
        repositories: [{ owner: "Acme", name: "Relay" }],
      };

      const owner = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(owner);
      yield* connectWorkspaceGitHub(workspaceId, acme);

      const created = yield* createAgent(owner, {
        taskId: null,
        workspaceId,
        idempotencyKey: `manager-vm-refused-${id}`,
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: null,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        machine: AGENT_MACHINE.DEVICE,
        inVm: true,
      });

      const manager = Option.getOrThrow(created).agent;

      const github = githubReaching([acme], undefined, {}, (sent) =>
        handedRepositoryMint(sent)
          ? Response.json({ message: "Validation Failed" }, { status: 422 })
          : undefined,
      );

      const renewed = yield* agentFirewallSources(
        { userId: owner, conversationId: manager.conversationId },
        manager,
      ).pipe(Effect.provide(Layer.merge(github.layer, LOCAL_AGENT_ENVIRONMENT)), Effect.exit);

      assert.ok(Exit.isFailure(renewed));
    }),
  );
});
