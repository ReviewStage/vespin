import {
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
  type SqliteValue,
  WEB_COLLECTIONS_BUDGET_BYTES,
} from "@repo/host/kept-sqlite";
import { warmStringCollation } from "@repo/host/local-database";
import {
  type BrowserWASQLiteDatabase,
  openBrowserWASQLiteOPFSDatabase,
} from "@tanstack/browser-db-sqlite-persistence";
import type { CollectionsDisk } from "../../../../apps/web/src/app/web-kept-collections.js";

export const DATABASE_OPENED = "<database opened>";

export interface SqlCall {
  readonly file: string;
  readonly sql: string;
  readonly start: number;
  readonly end: number;
  readonly rows: number;
}

export const sqlCalls: SqlCall[] = [];

const UNSET_PRAGMAS = /^PRAGMA (page_size|auto_vacuum) =/;

const setsPragmas = !new URLSearchParams(location.search).has("unset-pragmas");

function primitivesOver(file: string, database: BrowserWASQLiteDatabase): SqlitePrimitives {
  const execute = async (sql: string, params: readonly SqliteValue[] = []) => {
    const start = performance.now();
    const rows = await database.execute<SqliteRow>(sql, [...params]);
    sqlCalls.push({ file, sql, start, end: performance.now(), rows: rows.length });

    return rows;
  };

  return {
    exec: async (sql) => {
      if (!setsPragmas && UNSET_PRAGMAS.test(sql)) return;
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

export const TIMED_DISK: CollectionsDisk = {
  root: () => navigator.storage.getDirectory(),
  open: async (path) => {
    const start = performance.now();
    const opening = openBrowserWASQLiteOPFSDatabase({ databaseName: path });
    warmStringCollation();
    const database = await opening;
    sqlCalls.push({
      file: "collections",
      sql: DATABASE_OPENED,
      start,
      end: performance.now(),
      rows: 0,
    });

    return keptCollectionsOver(
      await keptSqliteStore(primitivesOver("collections", database), {
        budgetBytes: WEB_COLLECTIONS_BUDGET_BYTES,
        pageBytes: 16 * 1024,
      }),
    );
  },
  words: async (path) =>
    primitivesOver("words", await openBrowserWASQLiteOPFSDatabase({ databaseName: path })),
};
