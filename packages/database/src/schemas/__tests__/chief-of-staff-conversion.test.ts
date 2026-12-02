import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_ARCHIVER, AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { createAgent } from "../../models/agent-store.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, migrationStatements, openWorkspace } from "../../testing/index.js";
import { agentTable } from "../agent.js";
import { user } from "../auth.js";

/**
 * chief-of-staff-conversion.test.ts -- the migration that makes the two
 * Managers its members made by hand as their Chiefs of Staff into those
 * members' Chiefs of Staff, in place: run twice over Managers under the two
 * ids it names, one whose owner already has a Chief of Staff. Synthetic
 * accounts and rows throughout; the ids are the migration's own.
 */

const MIGRATION = "20261202022450_chief_of_staff_conversion";

/** The two Managers the migration converts, by the ids it names. */
const NAMED = {
  DEAN: "02ef6f9b-df68-4045-997e-a89a9828c95f",
  CHARLES: "a3c6bcef-9f16-4526-aafb-af180debeb45",
} as const;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** A Manager of the workspace made by the account, under the id given where one is, as its Chief of Staff where `chief` is set; its id. */
const openManager = (
  userId: string,
  workspaceId: string,
  options: { readonly id?: string; readonly chief?: boolean },
) =>
  Effect.gen(function* () {
    const made = Option.getOrThrow(
      yield* createAgent(userId, {
        taskId: null,
        workspaceId,
        idempotencyKey: randomUUID(),
        title: "My Chief of Staff",
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: null,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        ...(options.chief === true ? { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF } : undefined),
      }),
    ).agent;

    if (options.id === undefined) return made.id;
    const db = yield* Database;
    yield* db.update(agentTable).set({ id: options.id }).where(eq(agentTable.id, made.id));

    return options.id;
  });

/** The migration's statements run in one transaction, as the migrator runs them. */
const migrate = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* sql.withTransaction(Effect.forEach(statements, (statement) => sql.unsafe(statement)));
});

it.layer(getTestDB())("the Chief of Staff conversion", (it) => {
  it.effect(
    "makes a named Manager its owner's Chief of Staff, brought back and renamed, once, and leaves one whose owner already has one",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const dean = yield* openAccount;
        const charles = yield* openAccount;
        const workspaceId = yield* openWorkspace(dean);
        const charlesWorkspace = yield* openWorkspace(charles);

        yield* openManager(dean, workspaceId, { id: NAMED.DEAN });
        yield* openManager(charles, charlesWorkspace, { id: NAMED.CHARLES });
        const standing = yield* openManager(charles, charlesWorkspace, { chief: true });

        yield* db
          .update(agentTable)
          .set({
            archivedAt: new Date(0),
            archivedBy: { by: AGENT_ARCHIVER.MEMBER, userId: dean },
          })
          .where(eq(agentTable.id, NAMED.DEAN));

        yield* migrate;
        yield* migrate;

        const rows = yield* db
          .select({
            id: agentTable.id,
            managerRole: agentTable.managerRole,
            servesUserId: agentTable.servesUserId,
            title: agentTable.title,
            archivedAt: agentTable.archivedAt,
          })
          .from(agentTable)
          .where(inArray(agentTable.id, [NAMED.DEAN, NAMED.CHARLES, standing]));

        assert.deepEqual(
          rows.toSorted((one, other) => one.id.localeCompare(other.id)),
          [
            {
              id: NAMED.DEAN,
              managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
              servesUserId: dean,
              title: "Chief of Staff",
              archivedAt: null,
            },
            {
              id: NAMED.CHARLES,
              managerRole: null,
              servesUserId: null,
              title: "My Chief of Staff",
              archivedAt: null,
            },
            {
              id: standing,
              managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
              servesUserId: charles,
              title: "My Chief of Staff",
              archivedAt: null,
            },
          ].toSorted((one, other) => one.id.localeCompare(other.id)),
        );
      }),
  );
});
