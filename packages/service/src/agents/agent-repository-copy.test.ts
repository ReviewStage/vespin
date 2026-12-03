/**
 * agent-repository-copy.test.ts -- an agent's background copy: started for what its sandbox's disk lacks, its record moved on as a poll reads each repository land, and its credentials taken off its firewall as it ends.
 *
 * The sandboxes are the in-memory ones, a sandbox's disk and its copy
 * answered by scripts of what they print; GitHub is a script reaching the
 * workspace's repositories; the store is PGlite. Synthetic accounts and
 * repository names throughout.
 */

import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { readFirewallClones } from "@repo/database/models/sandbox-firewall-store";
import { agentRepositoryCopy } from "@repo/database/schemas/agent-repository-copy";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { agentCopyEnded, agentCopyPolled, agentCopyStarted } from "./agent-repository-copy.js";
import { agentSandboxName } from "./agent-sandbox-open.js";

const SESSION = "sbs_copy_fixture";

it.layer(getTestDB())("an agent's background repository copy", (it) => {
  it.effect(
    "copies only what its disk lacks, counts each repository a poll reads land, and takes its credentials off its firewall as it ends",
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

            // Note that the disk already holds the relay, as a fork of the drive would.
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

        const [row] = yield* Database.use((db) =>
          db.select().from(agentRepositoryCopy).where(eq(agentRepositoryCopy.agentId, manager.id)),
        );

        assert.ok(row !== undefined);
        assert.deepEqual([row.total, row.landed, row.failed, polled.done], [1, 1, 0, true]);
        assert.ok(row.endedAt !== null);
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
      // Note that the disk holds no repository under its owner's folder, as one opened on its own drive and cloned into its checkout.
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
});
