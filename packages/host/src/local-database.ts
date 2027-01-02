import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type { KeepCollection, RowsNow, StoredKind } from "@repo/sync";
import type { ViewportCursor, ViewportResult } from "@repo/sync/store-contract";
import { Context, Data, Effect, Option, Path, Schema, type Scope } from "effect";
import * as FileSystem from "effect/FileSystem";
import {
  columnsByTable,
  countsIn,
  handoverStatements,
  OTHER_COLUMNS,
  OWN_COLUMNS,
  outboxDropped,
  type QueuesLeft,
  queueReads,
  queuesOf,
} from "./account-queues.js";
import type { AccountSql, SqlStatement } from "./account-sql.js";
import { type CacheGenerations, generationDropped } from "./cache-generations.js";
import { DEVICE_STORED } from "./device-stored.js";
import type { PlacedInboxRow } from "./inbox-collections.js";
import type { Parking } from "./kept-parking.js";
import { keptRowsNow } from "./kept-rows-now.js";
import {
  type KeptWords,
  type KeptWordsDatabase,
  keptWordsInMemory,
  wordsOnFirstUse,
} from "./kept-words.js";
import {
  CREATE_TABLES,
  heldReadTable,
  isMigrated,
  type KeptHashes,
  keptHashes,
  keptRowsPlan,
  keptRowsStatements,
  META_ROWS,
  MIGRATED,
  metaIn,
  ROWS_OF_OTHER_KINDS,
  UNSIZED_HELD_READS_GONE,
  USER_VERSION,
} from "./local-tables.js";
import { ATTACHED, DETACHED, OTHER_DATABASE } from "./other-database.js";
import {
  type KeptFilesMeasured,
  SQLITE_MIGRATION_NAME,
  SQLITE_STORE,
  type StorageTelemetry,
  storageTelemetry,
  timed,
  timedNow,
} from "./storage-telemetry.js";

const ACCOUNTS_FOLDER = "accounts";

export const DATABASE_FILE = "local.sqlite";

export const ACCOUNT_DATABASE_FILE = "account.sqlite";

const QUEUES_LEFT_UNREAD = "host.localDatabase.queuesLeftUnread";

export const COLLECTIONS_FILE = "collections.sqlite";

export const WORDS_FILE = "words.sqlite";

const FOLDER_MODE = 0o700;

const FILE_MODE = 0o600;

const HELD_READ_SIZED = heldReadTable("held_read_sized");

const HELD_READ_SIZED_IN_PLACE = `
DROP TABLE held_read;
ALTER TABLE held_read_sized RENAME TO held_read;
`;

const unsizedHeldReadSchema = Schema.Struct({
  read: Schema.String,
  key: Schema.String,
  version: Schema.Number,
  at: Schema.Number,
  json: Schema.String,
});

const decodeUnsizedHeldReads = Schema.decodeUnknownSync(Schema.Array(unsizedHeldReadSchema));

export {
  KEPT_ROWS_GENERATION_VALUE,
  keptRowStands,
  keptRowsBroken,
  keptRowsHash,
  META_KEY,
} from "./local-tables.js";

export type LocalDatabaseValue = null | number | bigint | string | Uint8Array;

export type LocalDatabaseRow = Readonly<Record<string, LocalDatabaseValue>>;

interface LocalDatabaseStatement {
  readonly run: (...parameters: readonly LocalDatabaseValue[]) => void;
  readonly all: (...parameters: readonly LocalDatabaseValue[]) => readonly LocalDatabaseRow[];
}

export interface LocalDatabaseConnection {
  readonly exec: (sql: string) => void;
  readonly prepare: (sql: string) => LocalDatabaseStatement;
  readonly allAsync?:
    | ((
        sql: string,
        parameters: readonly LocalDatabaseValue[],
      ) => Promise<readonly LocalDatabaseRow[]>)
    | undefined;
  readonly close: () => void;
}

export type InboxThreadsPage = (
  after: ViewportCursor | undefined,
  limit: number,
) => Promise<ViewportResult<PlacedInboxRow>>;

export interface KeptInTables {
  readonly keep: (stored: StoredKind) => KeepCollection | undefined;
  readonly rowsNow: RowsNow;
  readonly words: KeptWords;
  readonly inboxThreads: InboxThreadsPage;
}

type OpenTables = (
  collectionsFile: string | undefined,
  uncarried: (cause: unknown) => Promise<void>,
) => Promise<KeptInTables>;

export interface AccountDatabase {
  readonly sql: AccountSql;
  readonly tables?: OpenTables | undefined;
  readonly collections: () => Promise<KeptCollectionsDatabase>;
  readonly parking?: Parking | undefined;
  readonly close: () => Promise<void>;
}

export interface KeptStoreSize {
  readonly fileBytes: number;
  readonly evictedKinds: number;
  readonly files?: KeptFilesMeasured | undefined;
}

export type KeptReadNow = (
  sql: string,
  parameters: readonly LocalDatabaseValue[],
) => readonly LocalDatabaseRow[] | undefined;

export interface KeptCollectionsDatabase {
  readonly keep: (stored: StoredKind) => KeepCollection;
  readonly readNow?: KeptReadNow | undefined;
  readonly close: () => Promise<void>;
  readonly generations?: CacheGenerations | undefined;
  readonly words?: ((file: string) => Promise<KeptWordsDatabase>) | undefined;
  readonly parking?: Parking | undefined;
  readonly sized?: (() => Promise<KeptStoreSize>) | undefined;
}

const RETIRED_STORED = ["inboxItem", "pin", "managerPin"] as const;

export const KEPT_KINDS = { EVERY: "every" } as const;

export type KeptKinds = ReadonlySet<StoredKind["name"]> | typeof KEPT_KINDS.EVERY;

export interface KeptCollectionsDriver {
  readonly open: (file: string, telemetry?: StorageTelemetry) => Promise<KeptCollectionsDatabase>;
  readonly kept: KeptKinds;
  readonly heldRows?: number | undefined;
}

const keepsKind = (kept: KeptKinds, stored: StoredKind) =>
  kept === KEPT_KINDS.EVERY || kept.has(stored.name);

export const keepsNoKind = (kept: KeptKinds) => kept !== KEPT_KINDS.EVERY && kept.size === 0;

export const keepsInboxWords = (kept: KeptKinds) =>
  [DEVICE_STORED.INBOX_THREAD, DEVICE_STORED.INBOX_MESSAGE].every((stored) =>
    keepsKind(kept, stored),
  );

export interface AccountDatabaseDriver {
  readonly chosen: () => Promise<boolean>;
  readonly replacesLocal?: true;
  readonly open: (file: string, telemetry?: StorageTelemetry) => Promise<AccountDatabase>;
}

export interface LocalDatabaseDriverSeam {
  readonly open: (file: string) => LocalDatabaseConnection;
  readonly collections?: KeptCollectionsDriver | undefined;
  readonly words?: (file: string) => Promise<KeptWordsDatabase>;
  readonly away?: AwayChanges | undefined;
  readonly account?: AccountDatabaseDriver | undefined;
}

export type AwayChanges = (changed: (away: boolean) => Promise<void>) => () => void;

export { type Parked, type Parking, parked } from "./kept-parking.js";

export type { KeptWordsDatabase } from "./kept-words.js";

export interface KeptCollections {
  readonly keep: (stored: StoredKind) => KeepCollection | undefined;
  readonly rowsNow?: RowsNow | undefined;
  readonly words: KeptWords;
  readonly inboxThreads?: InboxThreadsPage | undefined;
  readonly retired: Effect.Effect<void, LocalDatabaseFailed>;
  readonly settled: Effect.Effect<void, LocalDatabaseFailed>;
  readonly heldRows?: number | undefined;
  readonly parking?: Parking | undefined;
  readonly unparked?: Effect.Effect<void> | undefined;
  readonly sized?: Effect.Effect<KeptStoreSize, LocalDatabaseFailed> | undefined;
}

export class LocalDatabaseDriver extends Context.Service<
  LocalDatabaseDriver,
  LocalDatabaseDriverSeam
>()("@repo/host/LocalDatabaseDriver") {}

export class LocalDatabaseFailed extends Data.TaggedError("LocalDatabaseFailed")<{
  readonly accountId: string;
  readonly cause: unknown;
}> {
  override get message(): string {
    return "The account's local database is unavailable.";
  }
}

export const accountFolder = Effect.fn("host/localDatabaseFolder")(function* (
  stateRoot: string,
  accountId: string,
) {
  const path = yield* Path.Path;

  if (
    accountId === "" ||
    accountId === "." ||
    accountId === ".." ||
    path.basename(accountId) !== accountId
  )
    return yield* new LocalDatabaseFailed({ accountId, cause: "not one path segment" });

  return path.join(stateRoot, ACCOUNTS_FOLDER, accountId);
});

export const folderMade = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.makeDirectory(folder, { recursive: true, mode: FOLDER_MODE });
  yield* fileSystem.chmod(folder, FOLDER_MODE);
});

export const filePlaced = Effect.fnUntraced(function* (file: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  if (!(yield* fileSystem.exists(file)))
    yield* fileSystem.writeFile(file, new Uint8Array(), { flag: "wx", mode: FILE_MODE });
  yield* fileSystem.chmod(file, FILE_MODE);
});

function unsizedHeldReadSized(connection: LocalDatabaseConnection): void {
  const columns = connection.prepare("PRAGMA table_info(held_read)").all();

  if (columns.length === 0 || columns.some((column) => column.name === "size")) return;
  connection.exec(HELD_READ_SIZED);

  const sized = connection.prepare(
    "INSERT INTO held_read_sized (read, key, version, at, size, json) VALUES (?, ?, ?, ?, ?, ?)",
  );

  for (const { read, key, version, at, json } of decodeUnsizedHeldReads(
    connection.prepare("SELECT read, key, version, at, json FROM held_read").all(),
  )) {
    sized.run(read, key, version, at, json.length, json);
  }

  connection.exec(HELD_READ_SIZED_IN_PLACE);
}

export function inTransaction(connection: LocalDatabaseConnection, step: () => void): void {
  connection.exec("BEGIN IMMEDIATE;");

  try {
    step();
    connection.exec("COMMIT;");
  } catch (cause) {
    connection.exec("ROLLBACK;");
    throw cause;
  }
}

function keptRowsReconciled(connection: LocalDatabaseConnection, hashes: KeptHashes): void {
  const plan = keptRowsPlan(connection.prepare(META_ROWS).all(), hashes);

  const others =
    plan.upgrades && plan.unchanged !== undefined
      ? connection.prepare(ROWS_OF_OTHER_KINDS).all(JSON.stringify(plan.unchanged))
      : [];

  ran(connection, keptRowsStatements(plan, others, hashes));
}

const queuesIn = (connection: LocalDatabaseConnection, reads: readonly string[]) =>
  queuesOf(reads.map((sql) => connection.prepare(sql).all()));

function ran(connection: LocalDatabaseConnection, statements: readonly SqlStatement[]): void {
  for (const { sql, params = [] } of statements) connection.prepare(sql).run(...params);
}

function prepared(connection: LocalDatabaseConnection, hashes: KeptHashes): void {
  connection.exec("PRAGMA journal_mode = WAL;");
  connection.exec("PRAGMA synchronous = NORMAL;");
  connection.exec("PRAGMA temp_store = MEMORY;");
  inTransaction(connection, () => {
    const migrated = isMigrated(connection.prepare(USER_VERSION).all());

    if (!migrated) unsizedHeldReadSized(connection);
    connection.exec(CREATE_TABLES);

    if (!migrated) {
      connection.exec(UNSIZED_HELD_READS_GONE);
      connection.exec(MIGRATED);
    }

    keptRowsReconciled(connection, hashes);
    const columns = columnsByTable(connection.prepare(OWN_COLUMNS).all());
    ran(connection, outboxDropped(queuesIn(connection, queueReads("main", columns)), columns));
  });
}

const ACCOUNT_READS_QUEUES_AGAIN = `PRAGMA ${OTHER_DATABASE}.user_version = 0`;

function queuesLeftAt(connection: LocalDatabaseConnection, file: string): QueuesLeft {
  connection.prepare(ATTACHED).run(file);

  try {
    connection.exec(ACCOUNT_READS_QUEUES_AGAIN);
    const columns = columnsByTable(connection.prepare(OTHER_COLUMNS).all());

    return queuesIn(connection, queueReads(OTHER_DATABASE, columns));
  } finally {
    connection.exec(DETACHED);
  }
}

function queuesTaken(connection: LocalDatabaseConnection, left: QueuesLeft | undefined): void {
  const counts = countsIn(metaIn(connection.prepare(META_ROWS).all()));

  inTransaction(connection, () => ran(connection, handoverStatements(counts, left)));
}

export const openLocalDatabase = Effect.fn("host/openLocalDatabase")(function* (
  stateRoot: string,
  accountId: string,
): Effect.fn.Return<
  LocalDatabaseConnection,
  LocalDatabaseFailed,
  LocalDatabaseDriver | FileSystem.FileSystem | Path.Path | Scope.Scope
> {
  const driver = yield* LocalDatabaseDriver;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* accountFolder(stateRoot, accountId);
  const file = path.join(folder, DATABASE_FILE);
  const hashes = yield* keptHashes;
  const telemetry = yield* storageTelemetry;
  const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });

  yield* folderMade(folder).pipe(Effect.andThen(filePlaced(file)), Effect.mapError(failed));

  const connection = yield* Effect.acquireRelease(
    Effect.try({
      try: () => {
        const connection = timedNow(
          () => driver.open(file),
          (timing) => telemetry.opened(SQLITE_STORE.LOCAL, timing),
        );

        try {
          timedNow(
            () => prepared(connection, hashes),
            (timing) =>
              telemetry.migrated(SQLITE_STORE.LOCAL, SQLITE_MIGRATION_NAME.TABLES, timing),
          );
        } catch (cause) {
          connection.close();
          throw cause;
        }

        return connection;
      },
      catch: failed,
    }),
    (opened) => Effect.sync(() => opened.close()),
  );

  const accountFile = path.join(folder, ACCOUNT_DATABASE_FILE);

  if (yield* fileSystem.exists(accountFile).pipe(Effect.mapError(failed))) {
    const left = yield* Effect.try(() => queuesLeftAt(connection, accountFile)).pipe(
      Effect.catch((failure) =>
        Effect.as(reportUnexpected(QUEUES_LEFT_UNREAD, { cause: failureKind(failure) }), undefined),
      ),
    );

    yield* Effect.try({ try: () => queuesTaken(connection, left), catch: failed });
  }

  return connection;
});

function storeSized(
  sized: (() => Promise<KeptStoreSize>) | undefined,
  accountId: string,
  telemetry: StorageTelemetry,
): Effect.Effect<KeptStoreSize, LocalDatabaseFailed> | undefined {
  if (sized === undefined) return undefined;

  return Effect.tryPromise({
    try: sized,
    catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
  }).pipe(
    Effect.tap((size) =>
      Effect.sync(() => {
        telemetry.evicted(size);

        if (size.files !== undefined) telemetry.filesMeasured(size.files);
      }),
    ),
  );
}

function retiredCollectionsDropped(
  generations: CacheGenerations | undefined,
  accountId: string,
  retired: readonly string[],
): Effect.Effect<void, LocalDatabaseFailed> {
  if (
    generations?.claimCacheGeneration === undefined ||
    generations.rotateCacheGeneration === undefined ||
    generations.releaseCacheGenerationClaim === undefined
  )
    return Effect.void;

  return Effect.tryPromise({
    try: async () => {
      for (const name of retired) {
        await generationDropped(generations, name);
      }
    },
    catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
  });
}

function claimsSettled(
  generations: CacheGenerations | undefined,
  accountId: string,
): Effect.Effect<void, LocalDatabaseFailed> {
  const settle = generations?.settleCacheClaims;

  if (settle === undefined) return Effect.void;

  return Effect.tryPromise({
    try: () => settle.call(generations),
    catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
  });
}

export function warmStringCollation(): void {
  void new Intl.Collator().compare("", "");
}

function parkingOver(parkings: readonly (Parking | undefined)[]): Parking {
  const each = (step: (parking: Parking) => Promise<void>) => async () => {
    await Promise.all(
      parkings.map((parking) => (parking === undefined ? undefined : step(parking))),
    );
  };

  return { park: each((parking) => parking.park()), resume: each((parking) => parking.resume()) };
}

export interface KeptWordsPlace {
  readonly place: string;
  readonly open?: ((file: string) => Promise<KeptWordsDatabase>) | undefined;
}

export const keptCollectionsAt = Effect.fn("host/keptCollectionsAt")(function* (
  collections: KeptCollectionsDriver,
  place: string,
  accountId: string,
  wordsAt?: KeptWordsPlace,
): Effect.fn.Return<KeptCollections, LocalDatabaseFailed, Scope.Scope> {
  const telemetry = yield* storageTelemetry;

  const opened = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () => {
        const opening = collections.open(place);
        warmStringCollation();

        return opening;
      },
      catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
    }),
    (database) => Effect.promise(() => database.close()),
  );

  const keep = (stored: StoredKind) =>
    keepsKind(collections.kept, stored) ? opened.keep(stored) : undefined;

  const wordsOpen = opened.words ?? wordsAt?.open;

  const lazyWords =
    wordsAt === undefined || wordsOpen === undefined
      ? undefined
      : yield* Effect.acquireRelease(
          Effect.sync(() => wordsOnFirstUse(() => wordsOpen(wordsAt.place))),
          (words) => Effect.promise(() => words.close()),
        );

  return {
    keep,
    rowsNow: opened.readNow === undefined ? undefined : keptRowsNow(opened.readNow),
    words: lazyWords?.words ?? keptWordsInMemory(),
    retired: retiredCollectionsDropped(opened.generations, accountId, RETIRED_STORED),
    settled: claimsSettled(opened.generations, accountId),
    heldRows: collections.heldRows,
    parking: parkingOver([opened.parking, lazyWords]),
    sized: storeSized(opened.sized, accountId, telemetry),
  };
});

const awayFollowed = (away: AwayChanges, parking: Parking) =>
  Effect.map(
    Effect.acquireRelease(
      Effect.sync(() => {
        let following = true;
        const stop = away((isAway) => (isAway ? parking.park() : parking.resume()));

        return () => {
          if (!following) return;
          following = false;
          stop();
        };
      }),
      (stop) => Effect.sync(stop),
    ),
    (stop) =>
      Effect.promise(async () => {
        stop();
        await parking.resume();
      }),
  );

export function keptBesideTables(kept: KeptCollections, tables: KeptInTables): KeptCollections {
  return {
    ...kept,
    keep: (stored) => tables.keep(stored) ?? kept.keep(stored),
    rowsNow: (stored, window) =>
      tables.keep(stored) === undefined
        ? kept.rowsNow?.(stored, window)
        : tables.rowsNow(stored, window),
    words: tables.words,
    inboxThreads: tables.inboxThreads,
  };
}

export const followedAway = Effect.fnUntraced(function* (
  kept: KeptCollections,
  away?: AwayChanges,
) {
  const unparked =
    away === undefined || kept.parking === undefined
      ? Effect.void
      : yield* awayFollowed(away, kept.parking);

  return { ...kept, unparked } satisfies KeptCollections;
});

export const openKeptCollections = Effect.fn("host/openKeptCollections")(function* (
  stateRoot: string,
  accountId: string,
  beside?: Parking,
): Effect.fn.Return<
  KeptCollections | undefined,
  LocalDatabaseFailed,
  LocalDatabaseDriver | FileSystem.FileSystem | Path.Path | Scope.Scope
> {
  const { collections, words, away } = yield* LocalDatabaseDriver;

  if (collections === undefined || keepsNoKind(collections.kept)) return undefined;
  const path = yield* Path.Path;
  const folder = yield* accountFolder(stateRoot, accountId);
  const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });

  const placedFile = (name: string) => {
    const file = path.join(folder, name);

    return filePlaced(file).pipe(Effect.as(file), Effect.mapError(failed));
  };

  const file = yield* placedFile(COLLECTIONS_FILE);
  const telemetry = yield* storageTelemetry;

  const wordsFile = keepsInboxWords(collections.kept)
    ? yield* placedFile(WORDS_FILE).pipe(Effect.option)
    : Option.none<string>();

  const kept = yield* keptCollectionsAt(
    {
      ...collections,
      open: (place) =>
        timed(
          () => collections.open(place, telemetry),
          (timing) => telemetry.opened(SQLITE_STORE.COLLECTIONS, timing),
        ),
    },
    file,
    accountId,
    Option.isNone(wordsFile) ? undefined : { place: wordsFile.value, open: words },
  );

  return yield* followedAway({ ...kept, parking: parkingOver([kept.parking, beside]) }, away);
});

export const forgetLocalDatabase = Effect.fn("host/forgetLocalDatabase")(function* (
  stateRoot: string,
  accountId: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = yield* accountFolder(stateRoot, accountId);

  yield* fileSystem
    .remove(folder, { recursive: true, force: true })
    .pipe(Effect.mapError((cause) => new LocalDatabaseFailed({ accountId, cause })));
});
