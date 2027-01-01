import {
  SQLITE_ERROR_CODE,
  type SqliteErrorCode,
  sqliteErrorCodeOf,
} from "@repo/host/sqlite-error-code";
import type { ExpoAsyncDatabase, OpenDatabaseAsync } from "./expo-connections.js";
import type { ExpoDatabase, OpenDatabase } from "./expo-sqlite-driver.js";

const SLOW_MS = 50;

const DISK_ERRORS: ReadonlySet<SqliteErrorCode | undefined> = new Set([
  SQLITE_ERROR_CODE.FULL,
  SQLITE_ERROR_CODE.CORRUPT,
  SQLITE_ERROR_CODE.NOTADB,
  SQLITE_ERROR_CODE.IOERR,
  SQLITE_ERROR_CODE.CANTOPEN,
  SQLITE_ERROR_CODE.READONLY,
]);

const OPENING = "open";

const SQLITE_MODE = { SYNC: "sync", ASYNC: "async" } as const;

type SqliteMode = (typeof SQLITE_MODE)[keyof typeof SQLITE_MODE];

export interface SqliteTiming {
  readonly statement: string;
  readonly mode: SqliteMode;
  readonly ms: number;
  readonly code: SqliteErrorCode | undefined;
}

export interface SqliteTold {
  readonly slow: (timing: SqliteTiming) => void;
  readonly busy: (timing: SqliteTiming) => void;
  readonly disk: (timing: SqliteTiming) => void;
}

const TEXT_LITERAL = /'(?:[^']|'')*'/g;

const OPERATION =
  /^\s*(select|with|insert|replace|update|delete|create|drop|alter|begin|commit|rollback|pragma|attach|detach|vacuum|analyze)\b/i;

const TABLE =
  /\b(?:from|into|join|update|on|table(?:\s+if\s+(?:not\s+)?exists)?)\s+(?:\w+\.)?"?([a-z_]\w*)/i;

const COLLECTION_TABLE = /^[ct]_/;

function statementNamed(sql: string): string {
  const unquoted = sql.replace(TEXT_LITERAL, "");
  const operation = OPERATION.exec(unquoted)?.[1]?.toLowerCase() ?? "other";
  const table = TABLE.exec(unquoted)?.[1];

  if (table === undefined) return operation;

  return `${operation} ${COLLECTION_TABLE.test(table) ? "collection" : table}`;
}

function timingOf(told: SqliteTold, mode: SqliteMode, sql: string) {
  const startedAt = performance.now();

  const ended = (code: SqliteErrorCode | undefined) => {
    const ms = Math.round(performance.now() - startedAt);
    const busy = code === SQLITE_ERROR_CODE.BUSY;
    const disk = DISK_ERRORS.has(code);
    const slow = ms > SLOW_MS;

    if (!busy && !disk && !slow) return;
    const timing = { statement: statementNamed(sql), mode, ms, code };

    if (slow) told.slow(timing);

    if (busy) told.busy(timing);

    if (disk) told.disk(timing);
  };

  return {
    ran: () => ended(undefined),
    failed: (cause: unknown) => ended(sqliteErrorCodeOf(cause)),
  };
}

function timed<Answer>(told: SqliteTold, sql: string, run: () => Answer): Answer {
  const timing = timingOf(told, SQLITE_MODE.SYNC, sql);

  try {
    const answer = run();
    timing.ran();

    return answer;
  } catch (cause) {
    timing.failed(cause);
    throw cause;
  }
}

async function timedAsync<Answer>(
  told: SqliteTold,
  sql: string,
  run: () => Promise<Answer>,
): Promise<Answer> {
  const timing = timingOf(told, SQLITE_MODE.ASYNC, sql);

  try {
    const answer = await run();
    timing.ran();

    return answer;
  } catch (cause) {
    timing.failed(cause);
    throw cause;
  }
}

function openRefused(told: SqliteTold, mode: SqliteMode, startedAt: number, cause: unknown): void {
  const code = sqliteErrorCodeOf(cause);

  if (!DISK_ERRORS.has(code)) return;
  told.disk({ statement: OPENING, mode, ms: Math.round(performance.now() - startedAt), code });
}

function openedOrTold(told: SqliteTold, open: () => ExpoDatabase): ExpoDatabase {
  const startedAt = performance.now();

  try {
    return open();
  } catch (cause) {
    openRefused(told, SQLITE_MODE.SYNC, startedAt, cause);
    throw cause;
  }
}

async function openedOrToldAsync(
  told: SqliteTold,
  open: () => Promise<ExpoAsyncDatabase>,
): Promise<ExpoAsyncDatabase> {
  const startedAt = performance.now();

  try {
    return await open();
  } catch (cause) {
    openRefused(told, SQLITE_MODE.ASYNC, startedAt, cause);
    throw cause;
  }
}

export function timedOpen(openDatabase: OpenDatabase, told: SqliteTold): OpenDatabase {
  return (name, options, directory): ExpoDatabase => {
    const database = openedOrTold(told, () => openDatabase(name, options, directory));

    return {
      execSync: (sql) => timed(told, sql, () => database.execSync(sql)),
      runSync: (sql, params) => timed(told, sql, () => database.runSync(sql, params)),
      getAllSync: (sql, params) => timed(told, sql, () => database.getAllSync(sql, params)),
      getAllAsync: <Row>(sql: string, params: Parameters<ExpoDatabase["getAllAsync"]>[1]) =>
        timedAsync(told, sql, () => database.getAllAsync<Row>(sql, params)),
      closeSync: () => database.closeSync(),
    };
  };
}

export function timedOpenAsync(
  openDatabaseAsync: OpenDatabaseAsync,
  told: SqliteTold,
): OpenDatabaseAsync {
  return async (name, options, directory): Promise<ExpoAsyncDatabase> => {
    const database = await openedOrToldAsync(told, () =>
      openDatabaseAsync(name, options, directory),
    );

    return {
      execAsync: (sql) => timedAsync(told, sql, () => database.execAsync(sql)),
      runAsync: (sql, params) => timedAsync(told, sql, () => database.runAsync(sql, params)),
      getAllAsync: <Row>(sql: string, params: Parameters<ExpoAsyncDatabase["getAllAsync"]>[1]) =>
        timedAsync(told, sql, () => database.getAllAsync<Row>(sql, params)),
      getAllSync: (sql, params) => timed(told, sql, () => database.getAllSync(sql, params)),
      closeAsync: () => database.closeAsync(),
    };
  };
}
