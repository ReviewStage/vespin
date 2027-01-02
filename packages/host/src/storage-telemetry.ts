import { defineMetric, METRIC_KIND, METRIC_UNIT, SyncTelemetry } from "@repo/sync";
import { Context, Effect, Exit, Option } from "effect";
import type { HeldSwept } from "./held-read-sweep.js";
import { type SqliteErrorCode, sqliteErrorCodeOf } from "./sqlite-error-code.js";

const SLOW_QUERY_MS = 50;

const OTHER = "other";

export const STORAGE_OUTCOME = { OK: "ok", FAILED: "failed" } as const;

type StorageOutcome = (typeof STORAGE_OUTCOME)[keyof typeof STORAGE_OUTCOME];

const OUTCOMES = Object.values(STORAGE_OUTCOME);

const SQL_OPERATIONS = [
  "select",
  "insert",
  "update",
  "delete",
  "with",
  "create",
  "drop",
  "alter",
  "pragma",
  "begin",
  "commit",
  "rollback",
  "savepoint",
  "release",
  "attach",
  "detach",
  OTHER,
] as const;

const COLLECTION_ROWS = "collection_rows";

const COLLECTION_TOMBSTONES = "collection_tombstones";

const SQL_TABLES = [
  "row",
  "held",
  "cursor",
  "held_read",
  "outbox",
  "refused",
  "draft",
  "meta",
  "message_words",
  "kind_opened",
  "applied_tx",
  "cache_generation",
  "cache_generation_claim",
  "cache_generation_sequence",
  "collection_expected_keys",
  "collection_metadata",
  "collection_registry",
  "collection_reset_epoch",
  "collection_version",
  "leader_term",
  "persisted_index_registry",
  "sqlite_master",
  COLLECTION_ROWS,
  COLLECTION_TOMBSTONES,
  OTHER,
] as const;

export const SQLITE_TURN = {
  EXEC: "exec",
  QUERY: "query",
  RUN: "run",
  READ_TRANSACTION: "readTransaction",
  TRANSACTION: "transaction",
} as const;

export type SqliteTurn = (typeof SQLITE_TURN)[keyof typeof SQLITE_TURN];

export const SQLITE_STORE = {
  LOCAL: "local",
  ACCOUNT: "account",
  COLLECTIONS: "collections",
  WORDS: "words",
} as const;

type SqliteStore = (typeof SQLITE_STORE)[keyof typeof SQLITE_STORE];

export const SQLITE_MIGRATION_NAME = {
  TABLES: "tables",
  SYNCED_TABLES: "synced_tables",
  CHAT_CARRIED: "chat_carried",
  INBOX_CARRIED: "inbox_carried",
  TASKS_CARRIED: "tasks_carried",
  AGENTS_CARRIED: "agents_carried",
  TASK_RECORDS_CARRIED: "task_records_carried",
  COMMENT_THREADS_CARRIED: "comment_threads_carried",
  PAGES_CARRIED: "pages_carried",
  REVISIONS_CARRIED: "revisions_carried",
} as const;

export type SqliteMigrationName =
  (typeof SQLITE_MIGRATION_NAME)[keyof typeof SQLITE_MIGRATION_NAME];

export const CHECKPOINT_OUTCOME = {
  COMPLETE: "complete",
  PARTIAL: "partial",
  FAILED: "failed",
} as const;

export interface KeptFileSizes {
  readonly databaseBytes: number;
  readonly walBytes: number;
  readonly shmBytes: number;
}

export interface WalCheckpoint {
  readonly milliseconds: number;
  readonly outcome: (typeof CHECKPOINT_OUTCOME)[keyof typeof CHECKPOINT_OUTCOME];
}

export interface KeptFilesMeasured extends KeptFileSizes {
  readonly checkpoint: WalCheckpoint;
}

export const TAB_STORE = { ROWS: "rows", HELD: "held", QUEUES: "queues" } as const;

export type TabStore = (typeof TAB_STORE)[keyof typeof TAB_STORE];

export const HELD_STORE = { LOCAL: "local", ACCOUNT: "account", TAB: "tab" } as const;

type HeldStore = (typeof HELD_STORE)[keyof typeof HELD_STORE];

export const LOCK_ASK = { EARLY: "early", WRITER: "writer", FORGET: "forget" } as const;

export type LockAsk = (typeof LOCK_ASK)[keyof typeof LOCK_ASK];

const DOM_EXCEPTIONS = [
  "AbortError",
  "ConstraintError",
  "DataCloneError",
  "DataError",
  "InvalidAccessError",
  "InvalidStateError",
  "NotFoundError",
  "NotReadableError",
  "OperationError",
  "QuotaExceededError",
  "ReadOnlyError",
  "SecurityError",
  "TimeoutError",
  "TransactionInactiveError",
  "UnknownError",
  "VersionError",
  OTHER,
] as const;

const SQLITE_QUERY = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.query",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { operation: SQL_OPERATIONS, table: SQL_TABLES },
});

const SQLITE_QUEUE_WAIT = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.queue_wait",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { operation: Object.values(SQLITE_TURN) },
});

const SQLITE_QUEUE_RUN = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.queue_run",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { operation: Object.values(SQLITE_TURN) },
});

const SQLITE_OPEN = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.open",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { store: Object.values(SQLITE_STORE), outcome: OUTCOMES },
});

const SQLITE_MIGRATION = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.migration",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: {
    store: Object.values(SQLITE_STORE),
    migration: Object.values(SQLITE_MIGRATION_NAME),
    outcome: OUTCOMES,
  },
});

const SQLITE_EVICTED_KINDS = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "storage.sqlite.evicted_kinds",
  attributes: {},
});

const SQLITE_VACUUM = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.vacuum",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { outcome: OUTCOMES },
});

const SQLITE_FILE = { DATABASE: "database", WAL: "wal", SHM: "shm" } as const;

const SQLITE_FILE_SIZE = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.file_size",
  unit: METRIC_UNIT.BYTE,
  attributes: { file: Object.values(SQLITE_FILE) },
});

const SQLITE_CHECKPOINT = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.sqlite.checkpoint",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { outcome: Object.values(CHECKPOINT_OUTCOME) },
});

const IDB_OPEN = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.idb.open",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { store: Object.values(TAB_STORE), outcome: OUTCOMES },
});

const IDB_TRANSACTION = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.idb.transaction",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: {
    store: Object.values(TAB_STORE),
    mode: ["readonly", "readwrite", "versionchange"],
    outcome: OUTCOMES,
  },
});

const IDB_ERROR = defineMetric({
  kind: METRIC_KIND.COUNTER,
  name: "storage.idb.error",
  attributes: {
    store: Object.values(TAB_STORE),
    operation: ["open", "transaction"],
    name: DOM_EXCEPTIONS,
  },
});

const LOCK_WAIT = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.lock.wait",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { ask: Object.values(LOCK_ASK) },
});

const BY_HELD_STORE = { store: Object.values(HELD_STORE) } as const;

const HELD_SWEEP = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.held_read.sweep",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: BY_HELD_STORE,
});

const HELD_SWEEP_CHARACTERS = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.held_read.sweep_characters",
  attributes: BY_HELD_STORE,
});

const HELD_SWEEP_EVICTED = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "storage.held_read.sweep_evicted",
  attributes: BY_HELD_STORE,
});

export interface Timing {
  readonly milliseconds: number;
  readonly outcome: StorageOutcome;
  readonly cause?: unknown;
}

export interface SqliteMigrated {
  readonly store: SqliteStore;
  readonly migration: SqliteMigrationName;
  readonly milliseconds: number;
  readonly outcome: StorageOutcome;
  readonly code: SqliteErrorCode | undefined;
}

export interface SqliteEvicted {
  readonly evictedKinds: number;
  readonly fileBytes: number;
}

export interface SqliteReportsSink {
  readonly migrated: (migrated: SqliteMigrated) => void;
  readonly evicted: (evicted: SqliteEvicted) => void;
}

const NO_REPORTS: SqliteReportsSink = { migrated: () => undefined, evicted: () => undefined };

export const SqliteReports = Context.Reference<SqliteReportsSink>("@repo/host/SqliteReports", {
  defaultValue: () => NO_REPORTS,
});

export interface StorageTelemetry {
  readonly queried: (sql: string, milliseconds: number) => void;
  readonly queueWaited: (turn: SqliteTurn, milliseconds: number) => void;
  readonly queueRan: (turn: SqliteTurn, milliseconds: number) => void;
  readonly opened: (store: SqliteStore, timing: Timing) => void;
  readonly migrated: (store: SqliteStore, migration: SqliteMigrationName, timing: Timing) => void;
  readonly evicted: (evicted: SqliteEvicted) => void;
  readonly vacuumed: (timing: Timing) => void;
  readonly filesMeasured: (files: KeptFilesMeasured) => void;
  readonly tabOpened: (store: TabStore, timing: Timing) => void;
  readonly tabTransacted: (store: TabStore, mode: IDBTransactionMode, timing: Timing) => void;
  readonly lockWaited: (ask: LockAsk, milliseconds: number) => void;
  readonly heldSwept: (store: HeldStore, swept: HeldSwept) => void;
}

const LEADING_WORD = /^\s*([a-z]+)/iu;

const FIRST_TABLE =
  /\b(?:FROM|INTO|UPDATE|TABLE)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:\w+\.)?["`]?(\w+)/iu;

const COLLECTION_TABLE = /^([ct])_[a-z0-9]+_[a-z0-9]+$/u;

function namedIn<const Name extends string>(names: readonly Name[], name: string | undefined) {
  return names.find((known) => known === name);
}

function tableOf(sql: string): (typeof SQL_TABLES)[number] {
  const name = FIRST_TABLE.exec(sql)?.[1];
  const known = namedIn(SQL_TABLES, name);

  if (known !== undefined || name === undefined) return known ?? OTHER;
  const kind = COLLECTION_TABLE.exec(name)?.[1];

  if (kind === undefined) return OTHER;

  return kind === "c" ? COLLECTION_ROWS : COLLECTION_TOMBSTONES;
}

function statementOf(sql: string) {
  const word = LEADING_WORD.exec(sql)?.[1]?.toLowerCase();

  return { operation: namedIn(SQL_OPERATIONS, word) ?? OTHER, table: tableOf(sql) };
}

function domExceptionOf(cause: unknown): (typeof DOM_EXCEPTIONS)[number] {
  return (cause instanceof DOMException ? namedIn(DOM_EXCEPTIONS, cause.name) : undefined) ?? OTHER;
}

export function storageTelemetryIn(services: Context.Context<never>): StorageTelemetry {
  const sink = Context.get(services, SyncTelemetry);
  const reports = Context.get(services, SqliteReports);
  const fork = Effect.runForkWith(services);

  return {
    queried: (sql, milliseconds) => {
      const statement = statementOf(sql);

      sink.distribution(SQLITE_QUERY, milliseconds, statement);

      if (milliseconds > SLOW_QUERY_MS) {
        fork(
          Effect.logWarning("a SQLite query was slow").pipe(
            Effect.annotateLogs({ ...statement, milliseconds }),
          ),
        );
      }
    },
    queueWaited: (operation, milliseconds) =>
      sink.distribution(SQLITE_QUEUE_WAIT, milliseconds, { operation }),
    queueRan: (operation, milliseconds) =>
      sink.distribution(SQLITE_QUEUE_RUN, milliseconds, { operation }),
    opened: (store, { milliseconds, outcome }) =>
      sink.distribution(SQLITE_OPEN, milliseconds, { store, outcome }),
    migrated: (store, migration, { milliseconds, outcome, cause }) => {
      sink.distribution(SQLITE_MIGRATION, milliseconds, { store, migration, outcome });
      reports.migrated({ store, migration, milliseconds, outcome, code: sqliteErrorCodeOf(cause) });
    },
    evicted: (evicted) => {
      if (evicted.evictedKinds === 0) return;
      sink.count(SQLITE_EVICTED_KINDS, evicted.evictedKinds, {});
      reports.evicted(evicted);
    },
    vacuumed: ({ milliseconds, outcome }) =>
      sink.distribution(SQLITE_VACUUM, milliseconds, { outcome }),
    filesMeasured: ({ databaseBytes, walBytes, shmBytes, checkpoint }) => {
      sink.distribution(SQLITE_FILE_SIZE, databaseBytes, { file: SQLITE_FILE.DATABASE });
      sink.distribution(SQLITE_FILE_SIZE, walBytes, { file: SQLITE_FILE.WAL });
      sink.distribution(SQLITE_FILE_SIZE, shmBytes, { file: SQLITE_FILE.SHM });
      sink.distribution(SQLITE_CHECKPOINT, checkpoint.milliseconds, {
        outcome: checkpoint.outcome,
      });
    },
    tabOpened: (store, { milliseconds, outcome, cause }) => {
      sink.distribution(IDB_OPEN, milliseconds, { store, outcome });

      if (outcome === STORAGE_OUTCOME.FAILED)
        sink.count(IDB_ERROR, 1, { store, operation: "open", name: domExceptionOf(cause) });
    },
    tabTransacted: (store, mode, { milliseconds, outcome, cause }) => {
      sink.distribution(IDB_TRANSACTION, milliseconds, { store, mode, outcome });

      if (outcome === STORAGE_OUTCOME.FAILED)
        sink.count(IDB_ERROR, 1, { store, operation: "transaction", name: domExceptionOf(cause) });
    },
    lockWaited: (ask, milliseconds) => sink.distribution(LOCK_WAIT, milliseconds, { ask }),
    heldSwept: (store, { milliseconds, characters, evicted }) => {
      sink.distribution(HELD_SWEEP, milliseconds, { store });
      sink.distribution(HELD_SWEEP_CHARACTERS, characters, { store });
      sink.distribution(HELD_SWEEP_EVICTED, evicted, { store });
    },
  };
}

export const storageTelemetry: Effect.Effect<StorageTelemetry> = Effect.map(
  Effect.context<never>(),
  storageTelemetryIn,
);

const succeededSince = (started: number): Timing => ({
  milliseconds: performance.now() - started,
  outcome: STORAGE_OUTCOME.OK,
});

const failedSince = (started: number, cause: unknown): Timing => ({
  milliseconds: performance.now() - started,
  outcome: STORAGE_OUTCOME.FAILED,
  cause,
});

export function timedNow<A>(step: () => A, told: (timing: Timing) => void): A {
  const started = performance.now();
  let answer: A;

  try {
    answer = step();
  } catch (cause) {
    told(failedSince(started, cause));
    throw cause;
  }

  told(succeededSince(started));

  return answer;
}

export async function timed<A>(step: () => Promise<A>, told: (timing: Timing) => void): Promise<A> {
  const started = performance.now();
  let answer: A;

  try {
    answer = await step();
  } catch (cause) {
    told(failedSince(started, cause));
    throw cause;
  }

  told(succeededSince(started));

  return answer;
}

export const timedEffect = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  told: (timing: Timing) => void,
): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    const started = performance.now();

    return Effect.onExit(effect, (exit) =>
      Effect.sync(() =>
        told(
          Exit.isSuccess(exit)
            ? succeededSince(started)
            : failedSince(started, Option.getOrUndefined(Exit.findErrorOption(exit))),
        ),
      ),
    );
  });
