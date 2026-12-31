import { type Holding, inOneTurn } from "@repo/host/account-sql";
import { accountStoreOver } from "@repo/host/account-store";
import {
  IOS_COLLECTIONS_BUDGET_BYTES,
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
} from "@repo/host/kept-sqlite";
import {
  type AccountDatabase,
  type AwayChanges,
  KEPT_KINDS,
  type KeptCollectionsDatabase,
  type KeptReadNow,
  type KeptWordsDatabase,
  type LocalDatabaseConnection,
  type LocalDatabaseDriverSeam,
  type LocalDatabaseRow,
  type LocalDatabaseValue,
  type Parked,
  parked,
} from "@repo/host/local-database";
import type { SQLiteBindValue, SQLiteOpenOptions, SQLiteRunResult } from "expo-sqlite";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";

const IOS_HELD_ROWS = 10_000;

const WRITER_PRAGMAS = "PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;";

const ACCOUNT_PRAGMAS = `${WRITER_PRAGMAS} PRAGMA temp_store = MEMORY;`;

const READER_PRAGMAS = "PRAGMA busy_timeout = 50; PRAGMA query_only = ON;";

export const OWN_CONNECTION: SQLiteOpenOptions = { useNewConnection: true };

type BindValues = SQLiteBindValue[];

function bindValues(parameters: readonly LocalDatabaseValue[]): BindValues {
  // SAFETY: every value but a `bigint` is one `expo-sqlite` types, and its native side binds a `bigint` as a 64-bit integer (`SQLiteBindValue.swift`), though its types leave one out.
  return parameters as BindValues;
}

interface ExpoDatabase {
  readonly execSync: (source: string) => void;
  readonly runSync: (source: string, params: BindValues) => void;
  readonly getAllSync: (source: string, params: BindValues) => readonly LocalDatabaseRow[];
  readonly getAllAsync: <Row>(source: string, params: BindValues) => Promise<Row[]>;
  readonly closeSync: () => void;
}

type OpenDatabase = (databaseName: string, options: undefined, directory: string) => ExpoDatabase;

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

interface PlacedFile {
  readonly name: string;
  readonly folder: string;
}

export function placed(file: string): PlacedFile {
  const slash = file.lastIndexOf("/");

  if (slash <= 0 || slash === file.length - 1) throw new Error(`not a file in a folder: ${file}`);

  return { name: file.slice(slash + 1), folder: file.slice(0, slash) };
}

function openAt(openDatabase: OpenDatabase, file: string): LocalDatabaseConnection {
  const { name, folder } = placed(file);
  const database = openDatabase(name, undefined, folder);

  try {
    database.execSync(WRITER_PRAGMAS);
  } catch (cause) {
    database.closeSync();
    throw cause;
  }

  noteLaunchPhase(LAUNCH_PHASE.LOCAL);

  return {
    exec: (sql) => database.execSync(sql),
    prepare: (sql) => ({
      run: (...parameters) => {
        database.runSync(sql, bindValues(parameters));
      },
      all: (...parameters) => database.getAllSync(sql, bindValues(parameters)),
    }),
    allAsync: (sql, parameters) =>
      database.getAllAsync<LocalDatabaseRow>(sql, bindValues(parameters)),
    close: () => database.closeSync(),
  };
}

interface KeptConnections {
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

async function connectionsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  { name, folder }: PlacedFile,
  pragmas = WRITER_PRAGMAS,
): Promise<KeptConnections> {
  const [writer, reader] = await Promise.allSettled([
    openedWith(openDatabaseAsync(name, undefined, folder), `${pragmas} PRAGMA user_version;`),
    openedWith(openDatabaseAsync(name, OWN_CONNECTION, folder), READER_PRAGMAS),
  ]);

  if (writer.status === "rejected") {
    if (reader.status === "fulfilled") await reader.value.closeAsync();
    throw writer.reason;
  }

  if (reader.status === "rejected") {
    await writer.value.closeAsync();
    throw reader.reason;
  }

  return { writer: writer.value, reader: reader.value };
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

function asyncPrimitives(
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

async function collectionsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
): Promise<KeptCollectionsDatabase> {
  const place = placed(file);
  const opening = () => connectionsAt(openDatabaseAsync, place);
  const opened = await opening();
  const database = parked(opened, opening, connectionsClosed);

  const held: Holding = (step) => database.use(({ writer }) => step(primitivesOver(writer)));

  const store = await keptSqliteStore(asyncPrimitives(database, held), {
    budgetBytes: IOS_COLLECTIONS_BUDGET_BYTES,
  });

  noteLaunchPhase(LAUNCH_PHASE.KEPT);

  return {
    ...keptCollectionsOver(store),
    readNow: (sql, parameters) => database.now()?.reader?.getAllSync(sql, bindValues(parameters)),
    parking: database,
  };
}

interface AccountConnections extends KeptConnections {
  readonly inTurn: Holding;
}

async function accountAt(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
): Promise<AccountDatabase> {
  const place = placed(file);

  const opening = async (): Promise<AccountConnections> => {
    const connections = await connectionsAt(openDatabaseAsync, place, ACCOUNT_PRAGMAS);

    return { ...connections, inTurn: inOneTurn(primitivesOver(connections.writer)) };
  };

  const database = parked(await opening(), opening, connectionsClosed);
  const inFront: Holding = (step) => database.use(({ inTurn }) => inTurn(step));
  const evenAway: Holding = (step) => database.usedAway(({ inTurn }) => inTurn(step));

  const readNow: KeptReadNow = (sql, parameters) =>
    database.now()?.reader?.getAllSync(sql, bindValues(parameters));

  const account = await accountStoreOver(
    asyncPrimitives(database, inFront),
    { budgetBytes: IOS_COLLECTIONS_BUDGET_BYTES },
    inFront,
    evenAway,
  );

  noteLaunchPhase(LAUNCH_PHASE.LOCAL);

  return {
    sql: { ...account.sql, readNow },
    collections: async () => {
      const store = await account.store();
      noteLaunchPhase(LAUNCH_PHASE.KEPT);

      return {
        ...keptCollectionsOver(store),
        readNow,
        parking: database,
      };
    },
    close: account.close,
  };
}

async function wordsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
): Promise<KeptWordsDatabase> {
  const { name, folder } = placed(file);

  return primitivesOver(
    await openedWith(
      openDatabaseAsync(name, undefined, folder),
      `${WRITER_PRAGMAS} PRAGMA journal_mode = WAL;`,
    ),
  );
}

export function expoSqliteDriver(
  openDatabase: OpenDatabase,
  openDatabaseAsync: OpenDatabaseAsync,
  away?: AwayChanges,
  accountChosen: () => Promise<boolean> = () => Promise.resolve(false),
): LocalDatabaseDriverSeam {
  return {
    open: (file) => openAt(openDatabase, file),
    collections: {
      open: (file) => collectionsAt(openDatabaseAsync, file),
      kept: KEPT_KINDS.EVERY,
      heldRows: IOS_HELD_ROWS,
    },
    words: (file) => wordsAt(openDatabaseAsync, file),
    away,
    account: { chosen: accountChosen, open: (file) => accountAt(openDatabaseAsync, file) },
  };
}
