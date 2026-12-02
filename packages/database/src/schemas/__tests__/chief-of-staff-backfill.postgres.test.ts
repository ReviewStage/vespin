import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { and, eq } from "drizzle-orm";
import { Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { Database, type DatabaseServices } from "../../core/query.js";
import { sqlClientOverUrl } from "../../core/sql-client.js";
import {
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openWorkspace,
  STORE_TEST_DATABASE_ENVIRONMENT,
} from "../../testing/index.js";
import { agentTable } from "../agent.js";
import { user } from "../auth.js";
import { conversations } from "../storage.js";

/**
 * chief-of-staff-backfill.postgres.test.ts -- the Chief of Staff backfill
 * against an account's delete that commits while it runs, on a real
 * Postgres with a connection beside the test's own, which PGlite's one
 * connection cannot hold apart: the delete takes the account's row first,
 * the migration reads its membership and waits on that row, and the delete
 * commits. This file runs in CI's Postgres job, where
 * `APP_STORE_TEST_DATABASE_URL` names the database (`vitest.config.ts`).
 * Synthetic accounts throughout.
 */

const MIGRATION = "20261202040817_chief_of_staff_backfill";

/** How many times the test looks for the migration to wait on the delete's lock before it gives up. */
const LOCK_LOOKS = 500;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** Runs an effect on a connection of its own to the test's database, as `dispatch-claim.postgres.test.ts` does. */
const anotherConnection = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const [row] = yield* client<{ readonly name: string }>`select current_database() as name`;
  const url = new URL(process.env[STORE_TEST_DATABASE_ENVIRONMENT.URL] ?? "");
  url.pathname = `/${row?.name ?? ""}`;
  const layer = Layer.fresh(sqlClientOverUrl(url.toString()));

  return <A, E>(effect: Effect.Effect<A, E, DatabaseServices>) => Effect.provide(effect, layer);
});

/** The migration's statements run in one transaction, as the migrator runs them. */
const migrate = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* sql.withTransaction(Effect.forEach(statements, (statement) => sql.unsafe(statement)));
});

/** Waits until a session of this database waits on a lock, failing where none does within the looks. */
const untilWaiting = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  for (let look = 0; look < LOCK_LOOKS; look += 1) {
    const [row] = yield* client<{
      readonly waiting: number;
    }>`select count(*)::int as waiting from pg_locks where not granted and pid in (select pid from pg_stat_activity where datname = current_database())`;

    if ((row?.waiting ?? 0) > 0) return;
    yield* Effect.yieldNow;
  }

  return yield* Effect.die(new Error("the migration never waited on the delete"));
});

it.layer(getTestDB())("the Chief of Staff backfill against an account's delete", (it) => {
  it.effect(
    "passes over a member whose account a delete takes while it runs, and still makes the others theirs",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ada = yield* openAccount;
        const gone = yield* openAccount;
        const workspaceId = yield* openWorkspace(ada);
        yield* joinWorkspace(workspaceId, gone);
        const onAnother = yield* anotherConnection;
        const taken = yield* Deferred.make<void>();
        const commit = yield* Deferred.make<void>();

        // The delete takes the account's row and holds its transaction open until the migration waits on it.
        const deleting = yield* Effect.forkChild(
          onAnother(
            Effect.flatMap(SqlClient.SqlClient, (client) =>
              client.withTransaction(
                Effect.gen(function* () {
                  const other = yield* Database;
                  yield* other.delete(user).where(eq(user.id, gone));
                  yield* Deferred.succeed(taken, undefined);
                  yield* Deferred.await(commit);
                }),
              ),
            ),
          ),
        );

        yield* Deferred.await(taken);
        const migrating = yield* Effect.forkChild(Effect.exit(migrate));
        yield* onAnother(untilWaiting);
        yield* Deferred.succeed(commit, undefined);
        yield* Fiber.join(deleting);
        const migrated = yield* Fiber.join(migrating);

        assert.ok(Exit.isSuccess(migrated), String(migrated));

        const chiefs = yield* db
          .select({ servesUserId: agentTable.servesUserId })
          .from(agentTable)
          .where(
            and(
              eq(agentTable.organizationId, workspaceId),
              eq(agentTable.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF),
            ),
          );

        assert.deepEqual(chiefs, [{ servesUserId: ada }]);
        assert.deepEqual(
          yield* db
            .select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.userId, gone)),
          [],
        );
      }),
  );
});
