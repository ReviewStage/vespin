import { fileURLToPath } from "node:url";
import { type MigrationMeta, readMigrationFiles } from "drizzle-orm/migrator";
import { Data, Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../migrations", import.meta.url));

export const DRIZZLE_MIGRATIONS = {
  SCHEMA: "public",
  TABLE: "__drizzle_migrations",
} as const;

const MIGRATION_LOCK_TIMEOUT = "5s";

export class MigrationFolderUnreadable extends Data.TaggedError("MigrationFolderUnreadable")<{
  readonly folder: string;
  readonly cause: unknown;
  readonly message: string;
}> {}

export type MigrationError = MigrationFolderUnreadable | SqlError;

interface RecordedRow {
  readonly name: string | null;
}

function readFolder(
  folder: string,
): Effect.Effect<ReadonlyArray<MigrationMeta>, MigrationFolderUnreadable> {
  return Effect.try({
    try: () => readMigrationFiles({ migrationsFolder: folder }),
    catch: (cause) =>
      new MigrationFolderUnreadable({
        folder,
        cause,
        message: `Could not read the migrations in ${folder}`,
      }),
  });
}

const historyTable = Effect.map(
  SqlClient.SqlClient,
  (sql) => sql`${sql(DRIZZLE_MIGRATIONS.SCHEMA)}.${sql(DRIZZLE_MIGRATIONS.TABLE)}`,
);

const createHistoryTable = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const table = yield* historyTable;

  yield* sql`
    create table if not exists ${table} (
      id serial primary key,
      hash text not null,
      created_at bigint,
      name text,
      applied_at timestamp with time zone default now()
    )
  `;
});

const recordedNames = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<RecordedRow>`
    select name from ${sql(DRIZZLE_MIGRATIONS.SCHEMA)}.${sql(DRIZZLE_MIGRATIONS.TABLE)}
  `;

  return new Set(rows.flatMap((row) => (row.name === null ? [] : [row.name])));
});

const applyMigration = Effect.fn("web/applyMigration")(
  function* (migration: MigrationMeta) {
    const sql = yield* SqlClient.SqlClient;
    const table = yield* historyTable;

    yield* sql`select set_config('lock_timeout', ${MIGRATION_LOCK_TIMEOUT}, true)`;
    yield* Effect.forEach(migration.sql, (statement) => sql.unsafe(statement), { discard: true });
    yield* sql`
      insert into ${table} (hash, created_at, name)
      values (${migration.hash}, ${migration.folderMillis}, ${migration.name})
    `;
  },
  (apply) => Effect.flatMap(SqlClient.SqlClient, (sql) => sql.withTransaction(apply)),
);

export const runWebMigrations = /* @__PURE__ */ Effect.fn("web/runWebMigrations")(function* (
  folder: string = MIGRATIONS_FOLDER,
): Effect.fn.Return<ReadonlyArray<string>, MigrationError, SqlClient.SqlClient> {
  const local = yield* readFolder(folder);
  yield* createHistoryTable;
  const recorded = yield* recordedNames;
  const pending = local.filter((migration) => !recorded.has(migration.name));
  yield* Effect.forEach(pending, applyMigration, { discard: true });

  return pending.map((migration) => migration.name);
});
