import {
  type KeptSqliteSizes,
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
} from "@repo/host/kept-sqlite";
import type { KeptCollectionsDatabase, KeptWordsDatabase } from "@repo/host/local-database";
import {
  type BrowserWASQLiteDatabase,
  openBrowserWASQLiteOPFSDatabase,
} from "@tanstack/browser-db-sqlite-persistence";

function primitivesOver(database: BrowserWASQLiteDatabase): SqlitePrimitives {
  return {
    exec: async (sql) => {
      await database.execute(sql);
    },
    all: (sql, params) => database.execute<SqliteRow>(sql, params),
    run: async (sql, params) => {
      await database.execute(sql, params);
    },
    close: async () => {
      await database.close?.();
    },
  };
}

export function opfsDatabase(databaseName: string): Promise<BrowserWASQLiteDatabase> {
  return openBrowserWASQLiteOPFSDatabase({ databaseName });
}

export async function keptCollectionsIn(
  database: BrowserWASQLiteDatabase,
  sizes: KeptSqliteSizes,
): Promise<KeptCollectionsDatabase> {
  return keptCollectionsOver(await keptSqliteStore(primitivesOver(database), sizes));
}

export function keptWordsIn(database: BrowserWASQLiteDatabase): KeptWordsDatabase {
  return primitivesOver(database);
}
