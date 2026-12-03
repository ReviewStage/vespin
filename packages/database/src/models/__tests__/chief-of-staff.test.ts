import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, joinWorkspace, openWorkspace } from "../../testing/index.js";
import { ensureChiefOfStaff, workspacesWithoutChiefOfStaff } from "../chief-of-staff.js";

/**
 * chief-of-staff.test.ts -- a member's Chief of Staff made once, under their
 * own account, over a real dialect. Synthetic accounts.
 */

const CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
} as const;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Every agent the account owns, as a Chief of Staff is read. */
const ownedAgents = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({
        id: agentTable.id,
        organizationId: agentTable.organizationId,
        kind: agentTable.kind,
        taskId: agentTable.taskId,
        managerRole: agentTable.managerRole,
        servesUserId: agentTable.servesUserId,
        title: agentTable.title,
        conversationId: agentTable.conversationId,
      })
      .from(agentTable)
      .where(eq(agentTable.userId, userId)),
  );

it.layer(getTestDB())("a member's Chief of Staff", (it) => {
  it.effect("is made for no account that is not a member of the workspace", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      const stranger = yield* openAccount;
      const workspaceId = yield* openWorkspace(ada);

      const made = yield* ensureChiefOfStaff({ userId: stranger, workspaceId }, CHOICE);

      assert.ok(Option.isNone(made));
      assert.deepEqual(yield* ownedAgents(stranger), []);
    }),
  );

  it.effect(
    "is missing only from the member's own workspaces where none serves them, whoever else has one there",
    () =>
      Effect.gen(function* () {
        const ada = yield* openAccount;
        const grace = yield* openAccount;
        const served = yield* openWorkspace(ada);
        const unserved = yield* openWorkspace(ada);
        const shared = yield* openWorkspace(grace);
        yield* openWorkspace(grace);
        yield* joinWorkspace(shared, ada);
        yield* ensureChiefOfStaff({ userId: ada, workspaceId: served }, CHOICE);
        yield* ensureChiefOfStaff({ userId: grace, workspaceId: shared }, CHOICE);

        assert.deepEqual(
          (yield* workspacesWithoutChiefOfStaff(ada)).toSorted(),
          [unserved, shared].toSorted(),
        );
      }),
  );
});
