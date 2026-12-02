import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  AGENT_DEFAULT_CHOICE,
  AGENT_FALLBACK_CHOICE,
  MODEL_PROVIDER,
} from "@repo/features/models-wire";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { createAgent } from "../../models/agent-store.js";
import { CONVERSATION_KIND, CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openChiefOfStaff,
  openWorkspace,
} from "../../testing/index.js";
import { agentTable } from "../agent.js";
import { user } from "../auth.js";
import { accountPreference } from "../preferences.js";
import { conversations, turns } from "../storage.js";

/**
 * chief-of-staff-backfill.test.ts -- the migration that makes every member
 * who has no Chief of Staff one, as `ensureChiefOfStaff` makes one: run
 * twice over a workspace whose owner has one and a Manager beside it, and
 * a member who joined and has none, on Ask for approval and a model of
 * OpenAI's by default. Synthetic accounts and rows throughout.
 */

const MIGRATION = "20261202040817_chief_of_staff_backfill";

/** The default the joining member saved: a model of OpenAI's, which the backfill keeps, on Codex. */
const OPENAI_CHOICE = AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.OPENAI];

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** The migration's statements run in one transaction, as the migrator runs them. */
const migrate = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* sql.withTransaction(Effect.forEach(statements, (statement) => sql.unsafe(statement)));
});

/** Every Chief of Staff of the workspace, as the migration writes one. */
const chiefsOf = (workspaceId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({
        id: agentTable.id,
        userId: agentTable.userId,
        servesUserId: agentTable.servesUserId,
        taskId: agentTable.taskId,
        kind: agentTable.kind,
        title: agentTable.title,
        model: agentTable.model,
        effort: agentTable.effort,
        permissionMode: agentTable.permissionMode,
        face: agentTable.face,
        conversationId: agentTable.conversationId,
      })
      .from(agentTable)
      .where(
        and(
          eq(agentTable.organizationId, workspaceId),
          eq(agentTable.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF),
        ),
      ),
  );

it.layer(getTestDB())("the Chief of Staff backfill", (it) => {
  it.effect(
    "makes a member with none a blank Chief of Staff on their default model's harness and their Default permissions, in a face no Manager of the workspace wears, once, and keeps one standing",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ada = yield* openAccount;
        const dean = yield* openAccount;
        const workspaceId = yield* openWorkspace(ada);
        yield* joinWorkspace(workspaceId, dean);
        yield* db.insert(accountPreference).values({
          userId: dean,
          agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
          agentModel: OPENAI_CHOICE.model,
          agentEffort: OPENAI_CHOICE.effort,
        });
        const standing = yield* openChiefOfStaff(ada, workspaceId);

        yield* createAgent(ada, {
          taskId: null,
          workspaceId,
          idempotencyKey: randomUUID(),
          model: AGENT_DEFAULT_CHOICE.model,
          effort: AGENT_DEFAULT_CHOICE.effort,
          repository: null,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          kind: AGENT_KIND.MANAGER,
        });

        yield* migrate;
        yield* migrate;

        const chiefs = yield* chiefsOf(workspaceId);
        const kept = chiefs.filter((chief) => chief.servesUserId === ada);
        const [made, ...others] = chiefs.filter((chief) => chief.servesUserId === dean);

        assert.deepEqual(
          kept.map((chief) => chief.id),
          [standing.id],
        );
        assert.equal(others.length, 0);
        assert.ok(made);
        assert.deepEqual(
          {
            userId: made.userId,
            taskId: made.taskId,
            kind: made.kind,
            title: made.title,
            model: made.model,
            effort: made.effort,
            permissionMode: made.permissionMode,
          },
          {
            userId: dean,
            taskId: null,
            kind: AGENT_KIND.MANAGER,
            title: "Chief of Staff",
            model: OPENAI_CHOICE.model,
            effort: OPENAI_CHOICE.effort,
            permissionMode: AGENT_PERMISSION_MODE.ASK,
          },
        );

        // Note that the face is one no other unarchived Manager of the workspace wears.
        const worn = yield* db
          .select({ id: agentTable.id, face: agentTable.face })
          .from(agentTable)
          .where(eq(agentTable.organizationId, workspaceId));

        assert.ok(made.face !== null);
        assert.ok(
          worn
            .filter((other) => other.id !== made.id)
            .every(
              (other) =>
                other.face === null ||
                other.face.character !== made.face?.character ||
                other.face.color !== made.face.color,
            ),
          JSON.stringify(worn),
        );

        const opened = yield* db
          .select({
            userId: conversations.userId,
            kind: conversations.kind,
            runtime: conversations.runtime,
          })
          .from(conversations)
          .where(eq(conversations.id, made.conversationId));

        assert.deepEqual(opened, [
          {
            userId: dean,
            kind: CONVERSATION_KIND.AGENT,
            runtime: CONVERSATION_RUNTIME.CODEX,
          },
        ]);

        const turned = yield* db
          .select({ id: turns.id })
          .from(turns)
          .where(eq(turns.conversationId, made.conversationId));

        assert.deepEqual(turned, []);
      }),
  );
});
