import type { MigrationMeta } from "drizzle-orm/migrator";
import { Data, Duration, Effect, Predicate, Schedule } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

const ONLINE_MARK = "-- vespin:online";

const ONLINE_HEADER = /^-- vespin:online((?: [a-z_][a-z0-9_]*)+)$/;

const LEADING_COMMENTS = /^(?:\s|--[^\n]*(?:\n|$))*/;

const INDEX_BUILD = /^create\s+(?:unique\s+)?index\b/i;

const RERUNNABLE_INDEX_BUILD =
  /^create\s+(?:unique\s+)?index\s+concurrently\s+if\s+not\s+exists\s+("(?:[^"]|"")+"|\w+)/i;

const CONCURRENT_STATEMENT = /^(?:create|drop|reindex|alter)\b[^']*\bconcurrently\b/i;

const LONG_STATEMENT = /^(?:do\b|call\b|alter\s+table\b[^']*\bvalidate\s+constraint\b)/i;

const STATEMENT_LIMITS = {
  CONCURRENT: { lock: "5min", statement: "0" },
  LONG: { lock: "2s", statement: "0" },
  SHORT: { lock: "2s", statement: "30s" },
} as const;

type StatementLimits = (typeof STATEMENT_LIMITS)[keyof typeof STATEMENT_LIMITS];

const IDLE_IN_TRANSACTION_TIMEOUT = "30s";

const LOCK_RETRY = {
  FIRST: Duration.millis(200),
  LONGEST: Duration.seconds(5),
  GIVE_UP: Duration.minutes(2),
} as const;

const LOCK_BACKOFF = Schedule.exponential(LOCK_RETRY.FIRST).pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, LOCK_RETRY.LONGEST)),
  ),
  Schedule.jittered,
  Schedule.upTo({ duration: LOCK_RETRY.GIVE_UP }),
);

const DEPLOY_TABLE_LIMIT_BYTES = 1024 ** 3;

export class OnlineMigrationRefused extends Data.TaggedError("OnlineMigrationRefused")<{
  readonly migration: string;
  readonly message: string;
}> {}

export interface OnlineMigration {
  readonly name: string;
  readonly tables: ReadonlyArray<string>;
  readonly statements: ReadonlyArray<string>;
}

export function isOnline(migration: MigrationMeta): boolean {
  return migration.sql[0]?.startsWith(ONLINE_MARK) ?? false;
}

export const readOnline = Effect.fnUntraced(function* (
  migration: MigrationMeta,
): Effect.fn.Return<OnlineMigration, OnlineMigrationRefused> {
  const header = ONLINE_HEADER.exec(migration.sql[0]?.split(/\r?\n/, 1)[0] ?? "");

  if (header?.[1] === undefined) {
    return yield* new OnlineMigrationRefused({
      migration: migration.name,
      message: `${migration.name} must open with "${ONLINE_MARK} <table>…", naming every table it works on`,
    });
  }

  const statements = migration.sql.map((statement) => statement.replace(LEADING_COMMENTS, ""));

  if (statements.every((each) => each.length === 0)) {
    return yield* new OnlineMigrationRefused({
      migration: migration.name,
      message: `${migration.name} holds no statement to run`,
    });
  }

  if (statements.some((each) => INDEX_BUILD.test(each) && !RERUNNABLE_INDEX_BUILD.test(each))) {
    return yield* new OnlineMigrationRefused({
      migration: migration.name,
      message: `${migration.name} must build its indexes with CREATE INDEX CONCURRENTLY IF NOT EXISTS <name>, so a failed build can run again`,
    });
  }

  return { name: migration.name, tables: header[1].trim().split(" "), statements };
});

export const findOversizedTable = Effect.fnUntraced(function* (
  online: OnlineMigration,
): Effect.fn.Return<string | undefined, OnlineMigrationRefused | SqlError, SqlClient.SqlClient> {
  const sql = yield* SqlClient.SqlClient;

  for (const table of online.tables) {
    const rows = yield* sql<{ readonly oversized: boolean | null }>`
      select pg_total_relation_size(to_regclass(${`public.${table}`})) > ${DEPLOY_TABLE_LIMIT_BYTES}::bigint
        as oversized
    `;

    const oversized = rows[0]?.oversized ?? null;

    if (oversized === null) {
      return yield* new OnlineMigrationRefused({
        migration: online.name,
        message: `${online.name} names the table ${table}, which does not exist`,
      });
    }

    if (oversized) return table;
  }

  return undefined;
});

function limitsOf(statement: string): StatementLimits {
  if (CONCURRENT_STATEMENT.test(statement)) return STATEMENT_LIMITS.CONCURRENT;

  if (LONG_STATEMENT.test(statement)) return STATEMENT_LIMITS.LONG;

  return STATEMENT_LIMITS.SHORT;
}

const dropInvalidIndex = Effect.fnUntraced(function* (index: string) {
  const sql = yield* SqlClient.SqlClient;

  const invalid = yield* sql`
    select 1 from pg_index where indexrelid = to_regclass(${index}) and not indisvalid
  `;

  if (invalid.length > 0) yield* sql.unsafe(`drop index concurrently ${index}`);
});

function isLockFailure(error: SqlError): boolean {
  return (
    Predicate.isTagged(error.reason, "LockTimeoutError") ||
    Predicate.isTagged(error.reason, "DeadlockError")
  );
}

const runStatement = Effect.fnUntraced(
  function* (statement: string) {
    const sql = yield* SqlClient.SqlClient;
    const index = RERUNNABLE_INDEX_BUILD.exec(statement)?.[1];

    if (index !== undefined) yield* dropInvalidIndex(index);
    yield* sql.unsafe(statement);
  },
  Effect.tapError((error) =>
    isLockFailure(error)
      ? Effect.logWarning(`An online step will run again: ${error.reason._tag}`)
      : Effect.void,
  ),
  Effect.retry({ schedule: LOCK_BACKOFF, while: isLockFailure }),
);

const resetLimits = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`reset lock_timeout`;
  yield* sql`reset statement_timeout`;
  yield* sql`reset idle_in_transaction_session_timeout`;
});

export const runOnline = Effect.fn("web/runOnlineMigration")(
  function* (online: OnlineMigration) {
    const sql = yield* SqlClient.SqlClient;

    yield* Effect.logInfo(`Running ${online.name} online`);
    yield* sql`select set_config('idle_in_transaction_session_timeout', ${IDLE_IN_TRANSACTION_TIMEOUT}, false)`;

    for (const statement of online.statements) {
      const limits = limitsOf(statement);

      yield* sql`
        select set_config('lock_timeout', ${limits.lock}, false),
          set_config('statement_timeout', ${limits.statement}, false)
      `;
      yield* runStatement(statement);
    }
  },
  (run) =>
    Effect.acquireUseRelease(
      Effect.void,
      () => run,
      () => resetLimits,
    ),
);
