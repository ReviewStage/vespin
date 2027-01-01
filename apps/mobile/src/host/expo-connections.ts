import type { Holding } from "@repo/host/account-sql";
import type { SqlitePrimitives, SqliteRow } from "@repo/host/kept-sqlite";
import type { LocalDatabaseRow, LocalDatabaseValue, Parked } from "@repo/host/local-database";
import type { SQLiteBindValue, SQLiteOpenOptions, SQLiteRunResult } from "expo-sqlite";

export const OWN_CONNECTION: SQLiteOpenOptions = { useNewConnection: true };

export type BindValues = SQLiteBindValue[];

export function bindValues(parameters: readonly LocalDatabaseValue[]): BindValues {
  // SAFETY: every value but a `bigint` is one `expo-sqlite` types, and its native side binds a `bigint` as a 64-bit integer (`SQLiteBindValue.swift`), though its types leave one out.
  return parameters as BindValues;
}

export interface ExpoAsyncDatabase {
  readonly execAsync: (source: string) => Promise<void>;
  readonly runAsync: (source: string, params: BindValues) => Promise<SQLiteRunResult>;
  readonly getAllAsync: <Row>(source: string, params: BindValues) => Promise<Row[]>;
  readonly getAllSync: (source: string, params: BindValues) => readonly LocalDatabaseRow[];
  readonly closeAsync: () => Promise<void>;
}

export type OpenDatabaseAsync = (
  databaseName: string,
  options: SQLiteOpenOptions | undefined,
  directory: string,
) => Promise<ExpoAsyncDatabase>;

export interface PlacedFile {
  readonly name: string;
  readonly folder: string;
}

export function placed(file: string): PlacedFile {
  const slash = file.lastIndexOf("/");

  if (slash <= 0 || slash === file.length - 1) throw new Error(`not a file in a folder: ${file}`);

  return { name: file.slice(slash + 1), folder: file.slice(0, slash) };
}

export interface KeptConnections {
  readonly writer: ExpoAsyncDatabase;
  reader: ExpoAsyncDatabase | undefined;
}

export async function openedWith(
  opening: Promise<ExpoAsyncDatabase>,
  pragmas: string,
): Promise<ExpoAsyncDatabase> {
  const database = await opening;

  try {
    await database.execAsync(pragmas);
  } catch (cause) {
    await database.closeAsync();
    throw cause;
  }

  return database;
}

export async function connectionsClosed(connections: KeptConnections): Promise<void> {
  const { reader, writer } = connections;

  if (reader !== undefined) {
    await reader.closeAsync();
    connections.reader = undefined;
  }

  await writer.closeAsync();
}

export function primitivesOver(open: ExpoAsyncDatabase): SqlitePrimitives {
  return {
    exec: (sql) => open.execAsync(sql),
    all: (sql, params) => open.getAllAsync<SqliteRow>(sql, bindValues(params)),
    run: async (sql, params) => {
      await open.runAsync(sql, bindValues(params));
    },
    close: () => open.closeAsync(),
  };
}

export function asyncPrimitives(
  database: Pick<Parked<KeptConnections>, "close">,
  held: Holding,
): SqlitePrimitives {
  return {
    exec: (sql) => held((open) => open.exec(sql)),
    all: (sql, params) => held((open) => open.all(sql, params)),
    run: (sql, params) => held((open) => open.run(sql, params)),
    close: database.close,
    held,
  };
}
