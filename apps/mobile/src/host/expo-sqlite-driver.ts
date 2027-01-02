import type { Holding } from "@repo/host/account-sql";
import {
  IOS_COLLECTIONS_BUDGET_BYTES,
  keptCollectionsOver,
  keptSqliteStore,
} from "@repo/host/kept-sqlite";
import {
  type AwayChanges,
  KEPT_KINDS,
  type KeptCollectionsDatabase,
  type KeptWordsDatabase,
  type LocalDatabaseConnection,
  type LocalDatabaseDriverSeam,
  type LocalDatabaseRow,
  parked,
} from "@repo/host/local-database";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { openAccountSqlite } from "./account-sqlite.js";
import {
  asyncPrimitives,
  type BindValues,
  bindValues,
  connectionsClosed,
  type KeptConnections,
  type OpenDatabaseAsync,
  OWN_CONNECTION,
  openedWith,
  type PlacedFile,
  placed,
  primitivesOver,
} from "./expo-connections.js";
import { type FileBytes, keptFilesSized } from "./kept-files.js";

const IOS_HELD_ROWS = 10_000;

const WRITER_PRAGMAS = "PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;";

const READER_PRAGMAS = "PRAGMA busy_timeout = 50; PRAGMA query_only = ON;";

export interface ExpoDatabase {
  readonly execSync: (source: string) => void;
  readonly runSync: (source: string, params: BindValues) => void;
  readonly getAllSync: (source: string, params: BindValues) => readonly LocalDatabaseRow[];
  readonly getAllAsync: <Row>(source: string, params: BindValues) => Promise<Row[]>;
  readonly closeSync: () => void;
}

export type OpenDatabase = (
  databaseName: string,
  options: undefined,
  directory: string,
) => ExpoDatabase;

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

async function connectionsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  { name, folder }: PlacedFile,
): Promise<KeptConnections> {
  const [writer, reader] = await Promise.allSettled([
    openedWith(
      openDatabaseAsync(name, undefined, folder),
      `${WRITER_PRAGMAS} PRAGMA user_version;`,
    ),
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

async function collectionsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
  bytesOf: FileBytes | undefined,
): Promise<KeptCollectionsDatabase> {
  const place = placed(file);
  const opening = () => connectionsAt(openDatabaseAsync, place);
  const opened = await opening();
  const database = parked(opened, opening, connectionsClosed);

  const held: Holding = (step) => database.use(({ writer }) => step(primitivesOver(writer)));

  const store = await keptSqliteStore(asyncPrimitives(database, held), {
    budgetBytes: IOS_COLLECTIONS_BUDGET_BYTES,
    filesSized: keptFilesSized(bytesOf, file),
  });

  noteLaunchPhase(LAUNCH_PHASE.KEPT);

  return {
    ...keptCollectionsOver(store),
    readNow: (sql, parameters) => database.now()?.reader?.getAllSync(sql, bindValues(parameters)),
    parking: database,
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
  bytesOf?: FileBytes,
): LocalDatabaseDriverSeam {
  return {
    open: (file) => openAt(openDatabase, file),
    collections: {
      open: (file) => collectionsAt(openDatabaseAsync, file, bytesOf),
      kept: KEPT_KINDS.EVERY,
      heldRows: IOS_HELD_ROWS,
    },
    words: (file) => wordsAt(openDatabaseAsync, file),
    away,
    account: {
      chosen: accountChosen,
      replacesLocal: true,
      open: (file, telemetry) => openAccountSqlite(openDatabaseAsync, file, telemetry, bytesOf),
    },
  };
}
