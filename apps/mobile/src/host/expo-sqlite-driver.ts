import {
  type AwayChanges,
  KEPT_KINDS,
  type KeptCollectionsDatabase,
  type KeptWordsDatabase,
  type LocalDatabaseConnection,
  type LocalDatabaseDriverSeam,
  type LocalDatabaseRow,
  type LocalDatabaseValue,
  type Parked,
  parked,
} from "@repo/host/local-database";
import {
  createExpoSQLitePersistence,
  type ExpoSQLiteDatabaseLike,
  persistedCollectionOptions,
} from "@tanstack/expo-db-sqlite-persistence";
import type { SQLiteBindParams, SQLiteBindValue } from "expo-sqlite";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";

const IOS_HELD_ROWS = 10_000;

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

type ExpoAsyncDatabase = ExpoSQLiteDatabaseLike & { readonly closeAsync: () => Promise<void> };

type OpenDatabaseAsync = (
  databaseName: string,
  options: undefined,
  directory: string,
) => Promise<ExpoAsyncDatabase>;

interface PlacedFile {
  readonly name: string;
  readonly folder: string;
}

function placed(file: string): PlacedFile {
  const slash = file.lastIndexOf("/");

  if (slash <= 0 || slash === file.length - 1) throw new Error(`not a file in a folder: ${file}`);

  return { name: file.slice(slash + 1), folder: file.slice(0, slash) };
}

function openAt(openDatabase: OpenDatabase, file: string): LocalDatabaseConnection {
  const { name, folder } = placed(file);
  const database = openDatabase(name, undefined, folder);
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

const NO_PARAMS: SQLiteBindParams = [];

function parkedExpo(database: Parked<ExpoAsyncDatabase>): ExpoSQLiteDatabaseLike {
  return {
    execAsync: (sql) => database.use((open) => open.execAsync(sql)),
    getAllAsync: <T>(sql: string, params: SQLiteBindParams = NO_PARAMS) =>
      database.use((open) => open.getAllAsync<T>(sql, params)),
    runAsync: (sql: string, params: SQLiteBindParams = NO_PARAMS) =>
      database.use((open) => open.runAsync(sql, params)),
    withExclusiveTransactionAsync: (task) =>
      database.use((open) => open.withExclusiveTransactionAsync(task)),
  };
}

async function collectionsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
): Promise<KeptCollectionsDatabase> {
  const { name, folder } = placed(file);
  const opening = () => openDatabaseAsync(name, undefined, folder);
  const opened = await opening();
  await opened.execAsync("PRAGMA user_version");
  const database = parked(opened, opening, (open) => open.closeAsync());
  const persistence = createExpoSQLitePersistence({ database: parkedExpo(database) });

  noteLaunchPhase(LAUNCH_PHASE.KEPT);

  return {
    keep: (stored) => (config) =>
      persistedCollectionOptions({
        ...config,
        id: stored.name,
        schemaVersion: stored.version,
        persistence,
        syncMode: "on-demand",
      }),
    close: database.close,
    generations: persistence.adapter,
    parking: database,
  };
}

async function wordsAt(
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
): Promise<KeptWordsDatabase> {
  const { name, folder } = placed(file);
  const database = await openDatabaseAsync(name, undefined, folder);

  return {
    exec: (sql) => database.execAsync(sql),
    run: async (sql, params) => {
      await database.runAsync(sql, [...params]);
    },
    all: (sql, params) => database.getAllAsync<LocalDatabaseRow>(sql, [...params]),
    close: () => database.closeAsync(),
  };
}

export function expoSqliteDriver(
  openDatabase: OpenDatabase,
  openDatabaseAsync: OpenDatabaseAsync,
  away?: AwayChanges,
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
  };
}
