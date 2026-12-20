import { readdir } from "node:fs/promises";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { MIGRATIONS_FOLDER } from "../../core/migrator.js";
import { Database } from "../../core/query.js";
import { personalWorkspace } from "../../schemas/personal-workspace.js";
import { getTestDB, migrationStatements, openAccount, openWorkspace } from "../../testing/index.js";
import { homeWorkspaceOf } from "../home-workspace.js";

const HOME_FUNCTION = "FUNCTION home_workspace_of";

const homeFunctionStatements = Effect.gen(function* () {
  const folders = (yield* Effect.promise(() => readdir(MIGRATIONS_FOLDER))).toSorted();

  const statements = yield* Effect.forEach(folders, (folder) =>
    Effect.map(migrationStatements(folder), (each) =>
      each.filter((statement) => statement.includes(HOME_FUNCTION)),
    ),
  );

  return statements.flat();
});

const homeFunctionCount = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  const [row] = yield* client<{
    readonly count: number;
  }>`select count(*)::int as count from pg_proc where proname = 'home_workspace_of'`;

  return row?.count;
});

it.layer(getTestDB())("a member's home workspace", (it) => {
  it.effect(
    "stays one function whichever migration defines it last, read with a user's id alone",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const statements = yield* homeFunctionStatements;
        const userId = yield* openAccount;
        const personal = yield* openWorkspace(userId);
        yield* Database.use((db) =>
          db
            .insert(personalWorkspace)
            .values({ userId, organizationId: personal, createdAt: new Date(0) }),
        );
        const team = yield* openWorkspace(userId);

        expect(statements.length).toBeGreaterThan(0);
        expect(yield* homeFunctionCount).toBe(1);

        for (const order of [statements, statements.toReversed()]) {
          yield* Effect.forEach(order, (statement) => client.unsafe(statement), { discard: true });

          expect(yield* homeFunctionCount).toBe(1);
          expect(yield* homeWorkspaceOf(userId)).toBe(team);
        }
      }),
  );
});
