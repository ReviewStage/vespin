import type { SqlStatement } from "@repo/host/account-sql";
import { type Holding, inOneTransaction, inOneTurn, ranEach } from "@repo/host/account-sql";
import { accountStoreOver } from "@repo/host/account-store";
import {
  IOS_COLLECTIONS_BUDGET_BYTES,
  keptCollectionsOver,
  type SqliteRow,
  type SqliteValue,
} from "@repo/host/kept-sqlite";
import { type AccountDatabase, type KeptReadNow, parked } from "@repo/host/local-database";
import {
  SQLITE_MIGRATION_NAME,
  SQLITE_STORE,
  type SqliteMigrationName,
  type StorageTelemetry,
  timed,
} from "@repo/host/storage-telemetry";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { META_TABLE, STORED_VERSIONS, schemaStatements } from "./account-schema.js";
import { chatCarriedOver, chatLeftBehind } from "./chat-carried.js";
import { chatInTables } from "./chat-tables.js";
import {
  asyncPrimitives,
  bindValues,
  connectionsClosed,
  type KeptConnections,
  type OpenDatabaseAsync,
  OWN_CONNECTION,
  openedWith,
  placed,
  primitivesOver,
} from "./expo-connections.js";
import { type FileBytes, keptFilesSized } from "./kept-files.js";

const CONNECTION_PRAGMAS = "PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000;";

const WRITER_PRAGMAS = `PRAGMA auto_vacuum = INCREMENTAL; PRAGMA busy_timeout = 5000; ${CONNECTION_PRAGMAS} PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;`;

const READER_PRAGMAS = `PRAGMA busy_timeout = 50; ${CONNECTION_PRAGMAS} PRAGMA query_only = ON;`;

export interface SyncedTables {
  readonly read: (sql: string, params?: readonly SqliteValue[]) => Promise<readonly SqliteRow[]>;
  readonly write: (statements: readonly SqlStatement[]) => Promise<void>;
  readonly writeOver: (
    held: readonly SqlStatement[],
    statements: readonly SqlStatement[],
  ) => Promise<readonly (readonly SqliteRow[])[]>;
}

export interface AccountSqlite extends AccountDatabase {
  readonly synced: () => Promise<SyncedTables>;
}

interface Connections extends KeptConnections {
  readonly inTurn: Holding;
}

type Migrating = <A>(migration: SqliteMigrationName, step: () => Promise<A>) => Promise<A>;

const schemaMade = (holding: Holding, migrating: Migrating) =>
  holding((held) =>
    migrating(SQLITE_MIGRATION_NAME.SYNCED_TABLES, () =>
      inOneTransaction(held, async () => {
        await held.exec(META_TABLE);
        await ranEach(held, schemaStatements(await held.all(STORED_VERSIONS, [])));
      }),
    ),
  );

export async function openAccountSqlite(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
  telemetry?: StorageTelemetry,
  bytesOf?: FileBytes,
): Promise<AccountSqlite> {
  const migrating: Migrating = (migration, step) =>
    timed(step, (timing) => telemetry?.migrated(SQLITE_STORE.ACCOUNT, migration, timing));

  const { name, folder } = placed(file);

  const opening = async (): Promise<Connections> => {
    const writer = await openedWith(openDatabaseAsync(name, undefined, folder), WRITER_PRAGMAS);

    try {
      const reader = await openedWith(
        openDatabaseAsync(name, OWN_CONNECTION, folder),
        READER_PRAGMAS,
      );

      return { writer, reader, inTurn: inOneTurn(primitivesOver(writer)) };
    } catch (cause) {
      await writer.closeAsync();
      throw cause;
    }
  };

  const database = parked(await opening(), opening, connectionsClosed);
  const inFront: Holding = (step) => database.use(({ inTurn }) => inTurn(step));
  const evenAway: Holding = (step) => database.usedAway(({ inTurn }) => inTurn(step));

  const readNow: KeptReadNow = (sql, parameters) =>
    database.now()?.reader?.getAllSync(sql, bindValues(parameters));

  const account = await accountStoreOver(
    asyncPrimitives(database, inFront),
    { budgetBytes: IOS_COLLECTIONS_BUDGET_BYTES, filesSized: keptFilesSized(bytesOf, file) },
    inFront,
    evenAway,
  );

  const tablesOver = (holding: Holding): SyncedTables => ({
    read: (sql, params = []) =>
      database.use(({ reader, inTurn }) =>
        reader === undefined
          ? inTurn((writer) => writer.all(sql, params))
          : primitivesOver(reader).all(sql, params),
      ),
    write: (statements) =>
      holding((writer) => inOneTransaction(writer, () => ranEach(writer, statements))),
    writeOver: (held, statements) =>
      holding(async (writer) => {
        const rows: (readonly SqliteRow[])[] = [];

        for (const { sql: query, params = [] } of held) rows.push(await writer.all(query, params));
        await inOneTransaction(writer, () => ranEach(writer, statements));

        return rows;
      }),
  });

  noteLaunchPhase(LAUNCH_PHASE.LOCAL);

  return {
    sql: { ...account.sql, readNow },
    collections: async () => {
      const store = await account.store();
      noteLaunchPhase(LAUNCH_PHASE.KEPT);

      return { ...keptCollectionsOver(store), readNow, parking: database };
    },
    chat: async (collectionsFile, uncarried) => {
      await schemaMade(evenAway, migrating);

      try {
        await migrating(SQLITE_MIGRATION_NAME.CHAT_CARRIED, () =>
          chatCarriedOver(account.sql, collectionsFile),
        );
      } catch (cause) {
        await uncarried(cause);
        await chatLeftBehind(account.sql);
      }

      return chatInTables(tablesOver(inFront), readNow);
    },
    synced: async () => {
      await schemaMade(evenAway, migrating);

      return tablesOver(evenAway);
    },
    parking: database,
    close: account.close,
  };
}
