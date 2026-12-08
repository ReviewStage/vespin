import {
  type KeptSqliteSizes,
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
  WEB_COLLECTIONS_BUDGET_BYTES,
} from "@repo/host/kept-sqlite";
import type { KeptCollectionsDatabase, KeptWordsDatabase } from "@repo/host/local-database";
import {
  type BrowserWASQLiteDatabase,
  openBrowserWASQLiteOPFSDatabase,
} from "@tanstack/browser-db-sqlite-persistence";

const VFS_PATH_CHARACTERS = 64;

const LONGEST_SIDE_FILE_SUFFIX = "-journal";

const OPFS_PATH_CHARACTERS = VFS_PATH_CHARACTERS - LONGEST_SIDE_FILE_SUFFIX.length;

const WEB_COLLECTIONS_SIZES: KeptSqliteSizes = {
  budgetBytes: WEB_COLLECTIONS_BUDGET_BYTES,
  pageBytes: 16 * 1024,
};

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

export function opfsDatabase(
  databaseName: string,
  timeoutMs: number,
): Promise<BrowserWASQLiteDatabase> {
  if (databaseName.length > OPFS_PATH_CHARACTERS) {
    return Promise.reject(
      new RangeError(
        `an OPFS path of ${databaseName.length} characters is past the ${OPFS_PATH_CHARACTERS} wa-sqlite holds`,
      ),
    );
  }

  return openBrowserWASQLiteOPFSDatabase({ databaseName, timeoutMs });
}

export async function keptCollectionsIn(
  database: BrowserWASQLiteDatabase,
): Promise<KeptCollectionsDatabase> {
  return keptCollectionsOver(
    await keptSqliteStore(primitivesOver(database), WEB_COLLECTIONS_SIZES),
  );
}

export function keptWordsIn(database: BrowserWASQLiteDatabase): KeptWordsDatabase {
  return primitivesOver(database);
}
