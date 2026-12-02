import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect, Exit, Option } from "effect";
import { Database } from "../../core/query.js";
import { createAgent } from "../../models/agent-store.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, joinWorkspace, openWorkspace } from "../../testing/index.js";
import { agentTable } from "../agent.js";
import { user } from "../auth.js";

/**
 * agent-chief-of-staff.test.ts -- a member's Chief of Staff as the agent
 * table holds it, over a real dialect: one per member per workspace, any
 * number of shared Managers beside it, and gone with the member it serves.
 * Synthetic accounts.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** A Manager of `workspaceId` made by `userId`, marked as the Chief of Staff serving `serves` where one is named. */
const openManager = (userId: string, workspaceId: string, serves?: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const agent = Option.getOrThrow(
      yield* createAgent(userId, {
        taskId: null,
        workspaceId,
        idempotencyKey: randomUUID(),
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: null,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
      }),
    ).agent;

    if (serves === undefined) return agent.id;

    yield* db
      .update(agentTable)
      .set({ managerRole: MANAGER_ROLE.CHIEF_OF_STAFF, servesUserId: serves })
      .where(eq(agentTable.id, agent.id));

    return agent.id;
  });

it.layer(getTestDB())("a member's Chief of Staff", (it) => {
  it.effect(
    "stands once per member per workspace, beside shared Managers, another member's, and one in another workspace",
    () =>
      Effect.gen(function* () {
        const ada = yield* openAccount;
        const dean = yield* openAccount;
        const workspaceId = yield* openWorkspace(ada);
        const elsewhere = yield* openWorkspace(ada);
        yield* joinWorkspace(workspaceId, dean);

        yield* openManager(ada, workspaceId, ada);
        yield* openManager(ada, workspaceId);
        yield* openManager(ada, workspaceId);
        yield* openManager(dean, workspaceId, dean);
        yield* openManager(ada, elsewhere, ada);

        const second = yield* Effect.exit(openManager(ada, workspaceId, ada));

        assert.ok(Exit.isFailure(second));
      }),
  );

  it.effect("goes with the member it serves", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const ada = yield* openAccount;
      const dean = yield* openAccount;
      const workspaceId = yield* openWorkspace(ada);
      const served = yield* openManager(ada, workspaceId, dean);

      yield* db.delete(user).where(eq(user.id, dean));

      const left = yield* db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.id, served));

      assert.deepEqual(left, []);
    }),
  );
});
