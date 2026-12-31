import {
  type AccountSql,
  accountSqlOver,
  type Holding,
  inOneTurn,
  type SqlStatement,
} from "@repo/host/account-sql";
import type { SqliteRow, SqliteValue } from "@repo/host/kept-sqlite";
import { type Parking, parked } from "@repo/host/local-database";
import { META_TABLE, STORED_VERSIONS, schemaStatements } from "./account-schema.js";
import {
  connectionsClosed,
  type ExpoAsyncDatabase,
  type OpenDatabaseAsync,
  OWN_CONNECTION,
  openedWith,
  placed,
  primitivesOver,
} from "./expo-sqlite-driver.js";
import type { ProtectedOpen } from "./file-protection.js";

const CONNECTION_PRAGMAS =
  "PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000;";

const WRITER_PRAGMAS = `PRAGMA auto_vacuum = INCREMENTAL; ${CONNECTION_PRAGMAS} PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;`;

const READER_PRAGMAS = `${CONNECTION_PRAGMAS} PRAGMA query_only = ON;`;

export interface AccountSqlite extends Parking {
  readonly read: (sql: string, params?: readonly SqliteValue[]) => Promise<readonly SqliteRow[]>;
  readonly write: (statements: readonly SqlStatement[]) => Promise<void>;
  readonly writeOver: (
    held: readonly SqlStatement[],
    statements: readonly SqlStatement[],
  ) => Promise<readonly (readonly SqliteRow[])[]>;
  readonly close: () => Promise<void>;
}

interface Connections {
  readonly writer: ExpoAsyncDatabase;
  readonly reader: ExpoAsyncDatabase;
  readonly inTurn: Holding;
}

async function schemaMade(sql: AccountSql): Promise<void> {
  await sql.batch([{ sql: META_TABLE }]);
  await sql.batch(schemaStatements(await sql.all(STORED_VERSIONS)));
}

export function openAccountSqlite(
  openDatabaseAsync: OpenDatabaseAsync,
  protectedOpen: ProtectedOpen,
  file: string,
): Promise<AccountSqlite> {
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

  return protectedOpen(file, async () => {
    const database = parked(await opening(), opening, ({ writer, reader }) =>
      connectionsClosed({ writer, reader }),
    );

    const sql = accountSqlOver((step) => database.usedAway(({ inTurn }) => inTurn(step)));

    try {
      await schemaMade(sql);
    } catch (cause) {
      await database.close();
      throw cause;
    }

    return {
      read: (query, params = []) =>
        database.use(({ reader }) => primitivesOver(reader).all(query, params)),
      write: (statements) => sql.batch(statements),
      writeOver: (held, statements) =>
        database.usedAway(({ inTurn }) =>
          inTurn(async (writer) => {
            const rows: (readonly SqliteRow[])[] = [];

            for (const { sql: query, params = [] } of held)
              rows.push(await writer.all(query, params));
            await accountSqlOver((step) => step(writer)).batch(statements);

            return rows;
          }),
        ),
      park: database.park,
      resume: database.resume,
      close: database.close,
    };
  });
}
