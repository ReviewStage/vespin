import { fileURLToPath } from "node:url";
import { type MigrationMeta, readMigrationFiles } from "drizzle-orm/migrator";
import { Data, Duration, Effect, Predicate, Schedule } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import { EFFECT_MIGRATION_FOLDERS } from "./effect-migration-folders.js";
import {
  findOversizedTable,
  isOnline,
  OnlineMigrationRefused,
  readOnline,
  runOnline,
} from "./online-migration.js";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../migrations", import.meta.url));

export const DRIZZLE_MIGRATIONS = {
  SCHEMA: "public",
  TABLE: "__drizzle_migrations",
} as const;

const MIGRATION_LOCK_TIMEOUT = "5s";

export const ONLINE_TABLE_LIMIT_BYTES = {
  PRODUCTION: 1024 ** 3,
  PREVIEW: Number.POSITIVE_INFINITY,
} as const;

const RUN_LOCK = {
  KEY: 7_305_141_323,
  POLL: Duration.seconds(5),
  GIVE_UP: Duration.minutes(15),
} as const;

export const EFFECT_MIGRATIONS_TABLE = "effect_sql_migrations";

const FOLDER_OF_TAG: ReadonlyMap<string, string> = new Map(
  Object.entries(EFFECT_MIGRATION_FOLDERS),
);

class MigrationFolderUnreadable extends Data.TaggedError("MigrationFolderUnreadable")<{
  readonly folder: string;
  readonly cause: unknown;
  readonly message: string;
}> {}

class MigrationHistoryUnmapped extends Data.TaggedError("MigrationHistoryUnmapped")<{
  readonly tags: ReadonlyArray<string>;
  readonly message: string;
}> {}

class MigrationRunUnderWay extends Data.TaggedError("MigrationRunUnderWay")<{
  readonly message: string;
}> {}

export type MigrationError =
  | MigrationFolderUnreadable
  | MigrationHistoryUnmapped
  | MigrationRunUnderWay
  | OnlineMigrationRefused
  | SqlError;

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

const tableExists = (schema: string | undefined, table: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql`
      select 1 from information_schema.tables
      where table_schema = ${schema ?? sql.literal("current_schema()")} and table_name = ${table}
    `;

    return rows.length > 0;
  });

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

  if (!(yield* tableExists(DRIZZLE_MIGRATIONS.SCHEMA, DRIZZLE_MIGRATIONS.TABLE))) {
    return new Set<string>();
  }

  const rows = yield* sql<RecordedRow>`
    select name from ${sql(DRIZZLE_MIGRATIONS.SCHEMA)}.${sql(DRIZZLE_MIGRATIONS.TABLE)}
  `;

  return new Set(rows.flatMap((row) => (row.name === null ? [] : [row.name])));
});

const transferHistory = Effect.fn("web/transferHistory")(
  function* (local: ReadonlyArray<MigrationMeta>) {
    const sql = yield* SqlClient.SqlClient;

    if (yield* tableExists(DRIZZLE_MIGRATIONS.SCHEMA, DRIZZLE_MIGRATIONS.TABLE)) return;

    if (!(yield* tableExists(undefined, EFFECT_MIGRATIONS_TABLE))) return;
    const byFolder = new Map(local.map((migration) => [migration.name, migration]));

    const recorded = yield* sql<{ readonly name: string }>`
      select name from ${sql(EFFECT_MIGRATIONS_TABLE)} order by migration_id
    `;

    const transfers = recorded.map(({ name: tag }) => ({
      tag,
      migration: byFolder.get(FOLDER_OF_TAG.get(tag) ?? ""),
    }));

    const unmapped = transfers.flatMap(({ tag, migration }) => (migration ? [] : [tag]));

    if (unmapped.length > 0) {
      return yield* new MigrationHistoryUnmapped({
        tags: unmapped,
        message: `${EFFECT_MIGRATIONS_TABLE} records migrations with no folder in this build: ${unmapped.join(", ")}`,
      });
    }

    const table = yield* historyTable;
    yield* createHistoryTable;
    yield* Effect.forEach(
      transfers.flatMap(({ tag, migration }) => (migration ? [{ tag, migration }] : [])),
      ({ tag, migration }) => sql`
        insert into ${table} (hash, created_at, name, applied_at)
        select ${migration.hash}, ${migration.folderMillis}, ${migration.name}, created_at
        from ${sql(EFFECT_MIGRATIONS_TABLE)} where name = ${tag}
      `,
      { discard: true },
    );
  },
  (transfer) => Effect.flatMap(SqlClient.SqlClient, (sql) => sql.withTransaction(transfer)),
);

const recordMigration = Effect.fnUntraced(function* (migration: MigrationMeta) {
  const sql = yield* SqlClient.SqlClient;
  const table = yield* historyTable;

  yield* sql`
    insert into ${table} (hash, created_at, name)
    values (${migration.hash}, ${migration.folderMillis}, ${migration.name})
  `;
});

const applyInTransaction = Effect.fn("web/applyMigration")(
  function* (migration: MigrationMeta) {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`select set_config('lock_timeout', ${MIGRATION_LOCK_TIMEOUT}, true)`;
    yield* Effect.forEach(migration.sql, (statement) => sql.unsafe(statement), { discard: true });
    yield* recordMigration(migration);
  },
  (apply) => Effect.flatMap(SqlClient.SqlClient, (sql) => sql.withTransaction(apply)),
);

const applyMigration = Effect.fnUntraced(function* (
  migration: MigrationMeta,
  tableLimitBytes: number,
): Effect.fn.Return<boolean, OnlineMigrationRefused | SqlError, SqlClient.SqlClient> {
  if (!isOnline(migration)) {
    yield* applyInTransaction(migration);

    return true;
  }

  const online = yield* readOnline(migration);
  const oversized = yield* findOversizedTable(online, tableLimitBytes);

  if (oversized !== undefined) {
    yield* Effect.logWarning(
      `Left ${online.name} pending: ${oversized} is too large to work on during a deploy. Run \`pnpm --filter @repo/web db:migrate:online ${online.name}\``,
    );

    return false;
  }

  yield* runOnline(online);
  yield* recordMigration(migration);

  return true;
});

const takeRunLock = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{ readonly taken: boolean }>`
    select pg_try_advisory_lock(${RUN_LOCK.KEY}::bigint) as taken
  `;

  if (rows[0]?.taken !== true) {
    return yield* new MigrationRunUnderWay({
      message: "Another migration run holds this database",
    });
  }
}).pipe(
  Effect.retry({
    schedule: Schedule.spaced(RUN_LOCK.POLL).pipe(Schedule.upTo({ duration: RUN_LOCK.GIVE_UP })),
    while: Predicate.isTagged("MigrationRunUnderWay"),
  }),
);

const releaseRunLock = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql`select pg_advisory_unlock(${RUN_LOCK.KEY}::bigint)`,
);

const holdingRunLock = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.interruptible(takeRunLock),
    () => run,
    () => releaseRunLock,
  );

const pendingMigrations = Effect.fnUntraced(function* (local: ReadonlyArray<MigrationMeta>) {
  yield* transferHistory(local);
  yield* createHistoryTable;
  const recorded = yield* recordedNames;

  return local.filter((migration) => !recorded.has(migration.name));
});

const applyPending = Effect.fnUntraced(function* (
  folder: string,
  tableLimitBytes: number,
): Effect.fn.Return<ReadonlyArray<string>, MigrationError, SqlClient.SqlClient> {
  const pending = yield* pendingMigrations(yield* readFolder(folder));

  const applied = yield* Effect.filter(pending, (migration) =>
    applyMigration(migration, tableLimitBytes),
  );

  return applied.map((migration) => migration.name);
});

const applyOnlineNamed = Effect.fnUntraced(function* (
  name: string,
  folder: string,
): Effect.fn.Return<boolean, MigrationError, SqlClient.SqlClient> {
  const local = yield* readFolder(folder);
  const migration = local.find((each) => each.name === name);

  if (migration === undefined || !isOnline(migration)) {
    return yield* new OnlineMigrationRefused({
      migration: name,
      message: `${name} is not an online migration folder`,
    });
  }

  const pending = yield* pendingMigrations(local);

  if (!pending.includes(migration)) return false;

  if (pending[0] !== migration) {
    return yield* new OnlineMigrationRefused({
      migration: name,
      message: `${name} waits on ${pending[0]?.name}, which this database has not applied`,
    });
  }

  yield* runOnline(yield* readOnline(migration));
  yield* recordMigration(migration);

  return true;
});

export const runWebMigrations = /* @__PURE__ */ Effect.fn("web/runWebMigrations")(function* (
  folder: string = MIGRATIONS_FOLDER,
  tableLimitBytes: number = ONLINE_TABLE_LIMIT_BYTES.PRODUCTION,
): Effect.fn.Return<ReadonlyArray<string>, MigrationError, SqlClient.SqlClient> {
  return yield* holdingRunLock(applyPending(folder, tableLimitBytes));
});

export const runWebMigrationOnline = /* @__PURE__ */ Effect.fn("web/runWebMigrationOnline")(
  function* (
    name: string,
    folder: string = MIGRATIONS_FOLDER,
  ): Effect.fn.Return<boolean, MigrationError, SqlClient.SqlClient> {
    return yield* holdingRunLock(applyOnlineNamed(name, folder));
  },
);
