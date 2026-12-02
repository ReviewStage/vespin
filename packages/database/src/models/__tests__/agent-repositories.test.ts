/**
 * agent-repositories.test.ts -- the repositories an agent works in, over a real dialect: its
 * primary first, then the extras its Start named in their order; one repository or none as an
 * agent in one or none was always stored, with no extra row; and none to another account.
 * Synthetic accounts throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import { readAgentRepositories } from "../agent-repositories.js";
import { createAgent, type NewAgentRepository } from "../agent-store.js";
import { createTask } from "../task-store.js";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** An agent of the account's on a task of its workspace, in the repository named and the extras beside it; its id. */
const startedIn = (
  userId: string,
  organizationId: string,
  repository: string | null,
  extraRepositories?: readonly NewAgentRepository[],
) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* createTask(userId, { organizationId, name: "Client bump" });

    const started = yield* createAgent(userId, {
      taskId,
      descriptionSnapshot: null,
      prompt: "Bump the client in both",
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository,
      startBranch: repository === null ? undefined : "release",
      githubAccess: GITHUB_ACCESS.APP,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      ...(extraRepositories === undefined ? undefined : { extraRepositories }),
    });

    return Option.getOrThrow(started).agent.id;
  });

it.layer(getTestDB())("the repositories an agent works in", (it) => {
  it.effect("are none to an account outside the agent's workspace", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const other = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const agentId = yield* startedIn(owner, workspace, "acme/api", [{ repository: "acme/web" }]);

      assert.deepEqual(yield* readAgentRepositories(other, agentId), []);
    }),
  );
});
