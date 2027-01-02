import { Layer } from "effect";
import { accountDatabaseOf, accountStoreOver } from "../account-store.js";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  keptCollectionsOver,
  keptSqliteStore,
} from "../kept-sqlite.js";
import {
  type AccountDatabase,
  type LocalDatabaseConnection,
  LocalDatabaseDriver,
  type LocalDatabaseDriverSeam,
} from "../local-database.js";
import type { StorageTelemetry } from "../storage-telemetry.js";
import { nodeSqlite, nodeSqlitePrimitives } from "./node-sqlite-primitives.js";

function open(file: string): LocalDatabaseConnection {
  const database = new (nodeSqlite().DatabaseSync)(file);

  return {
    exec: (sql) => database.exec(sql),
    prepare: (sql) => {
      const statement = database.prepare(sql);

      return {
        run: (...parameters) => {
          statement.run(...parameters);
        },
        all: (...parameters) => statement.all(...parameters),
      };
    },
    close: () => database.close(),
  };
}

const nodeSqliteDriver: LocalDatabaseDriverSeam = {
  open,
  collections: {
    open: async (file, telemetry) =>
      keptCollectionsOver({
        ...(await keptSqliteStore(nodeSqlitePrimitives(file, telemetry), {
          budgetBytes: DESKTOP_COLLECTIONS_BUDGET_BYTES,
        })),
        words: async (wordsFile) => nodeSqlitePrimitives(wordsFile, telemetry),
      }),
    kept: new Set(),
  },
};

export const accountDatabaseAt = async (
  file: string,
  telemetry?: StorageTelemetry,
): Promise<AccountDatabase> =>
  accountDatabaseOf(
    await accountStoreOver(nodeSqlitePrimitives(file, telemetry), {
      budgetBytes: DESKTOP_COLLECTIONS_BUDGET_BYTES,
    }),
  );

export const nodeSqliteDriverLayer = Layer.succeed(LocalDatabaseDriver, nodeSqliteDriver);
