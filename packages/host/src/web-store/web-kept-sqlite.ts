import {
  type BrowserWASQLiteDatabase,
  openBrowserWASQLiteOPFSDatabase,
} from "@tanstack/browser-db-sqlite-persistence";
import { Data } from "effect";
import { accountDatabaseOf, accountStoreOver } from "../account-store.js";
import {
  type KeptSqliteSizes,
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
  WEB_COLLECTIONS_BUDGET_BYTES,
} from "../kept-sqlite.js";
import type {
  AccountDatabase,
  KeptCollectionsDatabase,
  KeptWordsDatabase,
} from "../local-database.js";

const VFS_PATH_BYTES = 64;

const LONGEST_SIDE_FILE_SUFFIX = "-journal";

const OPFS_PATH_BYTES = VFS_PATH_BYTES - LONGEST_SIDE_FILE_SUFFIX.length;

class OpfsPathTooLong extends Data.TaggedError("OpfsPathTooLong")<{
  readonly bytes: number;
  readonly limit: number;
}> {}

export const WEB_COLLECTIONS_SIZES: KeptSqliteSizes = {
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
  const pathBytes = new TextEncoder().encode(databaseName).length;

  if (pathBytes > OPFS_PATH_BYTES) {
    return Promise.reject(new OpfsPathTooLong({ bytes: pathBytes, limit: OPFS_PATH_BYTES }));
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

export async function accountDatabaseIn(
  database: BrowserWASQLiteDatabase,
): Promise<AccountDatabase> {
  return accountDatabaseOf(await accountStoreOver(primitivesOver(database), WEB_COLLECTIONS_SIZES));
}
