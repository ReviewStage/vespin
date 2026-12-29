import { accountDatabaseOf, accountStoreOver } from "@repo/host/account-store";
import {
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
  type SqliteValue,
} from "@repo/host/kept-sqlite";
import type { BrowserWASQLiteDatabase } from "@tanstack/browser-db-sqlite-persistence";
import { Duration } from "effect";
import {
  DATABASE_FILE,
  OPEN_TIMEOUT,
  type RawDisk,
} from "../../../../packages/host/src/web-store/web-kept-collections.js";
import {
  opfsDatabase,
  WEB_COLLECTIONS_SIZES,
} from "../../../../packages/host/src/web-store/web-kept-sqlite.js";

const DATABASE_OPENED = "<database opened>";

export interface SqlCall {
  readonly file: string;
  readonly sql: string;
  readonly start: number;
  readonly end: number;
  readonly rows: number;
}

export const sqlCalls: SqlCall[] = [];

function primitivesOver(file: string, database: BrowserWASQLiteDatabase): SqlitePrimitives {
  const execute = async (sql: string, params: readonly SqliteValue[] = []) => {
    const start = performance.now();
    const rows = await database.execute<SqliteRow>(sql, [...params]);
    sqlCalls.push({ file, sql, start, end: performance.now(), rows: rows.length });

    return rows;
  };

  return {
    exec: async (sql) => {
      await execute(sql);
    },
    all: (sql, params) => execute(sql, params),
    run: async (sql, params) => {
      await execute(sql, params);
    },
    close: async () => {
      await database.close?.();
    },
  };
}

interface TimedRaw {
  readonly database: BrowserWASQLiteDatabase;
  readonly close: () => Promise<void>;
}

export const TIMED_RAW: RawDisk<TimedRaw> = {
  root: () => navigator.storage.getDirectory(),
  raw: async (path) => {
    const start = performance.now();
    const database = await opfsDatabase(path, Duration.toMillis(OPEN_TIMEOUT));

    if (path.endsWith(DATABASE_FILE)) {
      sqlCalls.push({
        file: "collections",
        sql: DATABASE_OPENED,
        start,
        end: performance.now(),
        rows: 0,
      });
    }

    return {
      database,
      close: async () => {
        await database.close?.();
      },
    };
  },
  collections: async ({ database }) =>
    keptCollectionsOver(
      await keptSqliteStore(primitivesOver("collections", database), WEB_COLLECTIONS_SIZES),
    ),
  words: async ({ database }) => primitivesOver("words", database),
  account: async ({ database }) =>
    accountDatabaseOf(
      await accountStoreOver(primitivesOver("account", database), WEB_COLLECTIONS_SIZES),
    ),
};
