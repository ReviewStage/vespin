import type { KeepCollection, StoredKind } from "@repo/sync";
import { Context, Data, Effect, Option, Path, Predicate, Schema, type Scope } from "effect";
import * as FileSystem from "effect/FileSystem";
import { type CacheGenerations, generationDropped } from "./cache-generations.js";
import { INBOX_THREAD } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import { KEPT_LIST, keptRowSchemas } from "./kept-lists.js";
import type { Parking } from "./kept-parking.js";
import {
  type KeptWords,
  type KeptWordsDatabase,
  keptWordsInMemory,
  keptWordsOnceOpen,
  keptWordsThrough,
  parkedWords,
} from "./kept-words.js";
import { DEVICE_KEPT_KINDS } from "./sync-switches.js";

const ACCOUNTS_FOLDER = "accounts";

const DATABASE_FILE = "local.sqlite";

const COLLECTIONS_FILE = "collections.sqlite";

const WORDS_FILE = "words.sqlite";

const KEPT_FILES = [COLLECTIONS_FILE, WORDS_FILE];

const SQLITE_SIDECARS = ["-wal", "-shm", "-journal", ""];

const NOT_PARKED = Promise.resolve(undefined);

const FOLDER_MODE = 0o700;

const FILE_MODE = 0o600;

export const META_KEY = {
  SCHEMA_HASH: "schemaHash",
  ROWS_GENERATION: "rowsGeneration",
} as const;

const heldReadTable = (name: string) => `CREATE TABLE ${name} (
  read TEXT NOT NULL,
  key TEXT NOT NULL,
  version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  json TEXT NOT NULL,
  PRIMARY KEY (read, key)
) WITHOUT ROWID;
`;

const CREATE_TABLES = `
CREATE TABLE IF NOT EXISTS row (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  row TEXT NOT NULL,
  PRIMARY KEY (kind, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS held (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (read, workspace, key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS held_row ON held (kind, key);
CREATE TABLE IF NOT EXISTS cursor (
  read TEXT NOT NULL,
  workspace TEXT NOT NULL,
  cursor TEXT,
  PRIMARY KEY (read, workspace)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  input TEXT NOT NULL,
  kept_at INTEGER
);
CREATE TABLE IF NOT EXISTS refused (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entry TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS draft (
  task TEXT PRIMARY KEY,
  draft TEXT NOT NULL
) WITHOUT ROWID;
${heldReadTable("IF NOT EXISTS held_read")}CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
`;

const CLEAR_CACHED_LISTS = `
DELETE FROM row;
DELETE FROM held;
DELETE FROM cursor;
`;

const KIND_HASH_PREFIX = `${META_KEY.SCHEMA_HASH}:`;

const ROWS_OF_OTHER_KINDS =
  "SELECT kind, key, row FROM row WHERE kind NOT IN (SELECT value FROM json_each(?))";

const HELD_WITHOUT_ROW_GONE =
  "DELETE FROM held WHERE kind NOT IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM row WHERE row.kind = held.kind AND row.key = held.key)";

const OTHER_READS_READ_AGAIN_WHOLE =
  "UPDATE cursor SET cursor = NULL WHERE read NOT IN (SELECT value FROM json_each(?))";

const HELD_READ_SIZED = heldReadTable("held_read_sized");

const HELD_READ_SIZED_IN_PLACE = `
DROP TABLE held_read;
ALTER TABLE held_read_sized RENAME TO held_read;
`;

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));

const keptRowGuards: ReadonlyMap<string, (text: string) => boolean> = new Map(
  Object.entries(keptRowSchemas.fields).map(([kind, schema]) => {
    const stands = Schema.is(schema);

    return [kind, (text: string) => Option.exists(decodeJson(text), stands)];
  }),
);

const KEPT_ROWS_BREAKING_GENERATION = 2;

const STORED_ROWS_GENERATION_BEFORE_KEPT = 2;

const storedRowSchema = Schema.Struct({
  kind: Schema.String,
  key: Schema.String,
  row: Schema.String,
});

const unsizedHeldReadSchema = Schema.Struct({
  read: Schema.String,
  key: Schema.String,
  version: Schema.Number,
  at: Schema.Number,
  json: Schema.String,
});

const decodeUnsizedHeldReads = Schema.decodeUnknownSync(Schema.Array(unsizedHeldReadSchema));

const decodeStoredHashes = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.String })),
);

const decodeStoredRows = Schema.decodeUnknownSync(Schema.Array(storedRowSchema));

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

export interface KeptStoreSize {
  readonly fileBytes: number;
  readonly evictedKinds: number;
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
  readonly open: (file: string) => Promise<KeptCollectionsDatabase>;
  readonly kept: KeptKinds;
  readonly heldRows?: number | undefined;
}

export type KeepsKind = (name: StoredKind["name"]) => boolean;

export const KEEPS_EVERY_KIND: KeepsKind = () => true;

export const keepsKind = (kept: KeptKinds, stored: StoredKind) =>
  kept === KEPT_KINDS.EVERY || kept.has(stored.name);

export const keepsNoKind = (kept: KeptKinds, keeps: KeepsKind) =>
  kept !== KEPT_KINDS.EVERY && ![...kept].some(keeps);

export const keepsInboxWords = (kept: KeptKinds, keeps: KeepsKind) =>
  [INBOX_THREAD.stored, INBOX_MESSAGE.stored].every(
    (stored) => stored !== undefined && keepsKind(kept, stored) && keeps(stored.name),
  );

export const sqliteFilesOf = (name: string): readonly string[] =>
  SQLITE_SIDECARS.map((sidecar) => `${name}${sidecar}`);

export interface LocalDatabaseDriverSeam {
  readonly open: (file: string) => LocalDatabaseConnection;
  readonly collections?: KeptCollectionsDriver | undefined;
  readonly words?: (file: string) => Promise<KeptWordsDatabase>;
  readonly away?: AwayChanges | undefined;
}

export type AwayChanges = (changed: (away: boolean) => Promise<void>) => () => void;

export { type Parked, type Parking, parked } from "./kept-parking.js";

export type { KeptWordsDatabase } from "./kept-words.js";

export interface KeptCollections {
  readonly keep: (stored: StoredKind) => KeepCollection | undefined;
  readonly readNow?: KeptReadNow | undefined;
  readonly words: KeptWords;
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

export function keptRowStands(kind: string, text: string): boolean {
  const guard = keptRowGuards.get(kind);

  return guard?.(text) === true;
}

export function keptRowsBroken(storedGeneration: string | undefined): boolean {
  return (
    Number(storedGeneration ?? STORED_ROWS_GENERATION_BEFORE_KEPT) !== KEPT_ROWS_BREAKING_GENERATION
  );
}

export const KEPT_ROWS_GENERATION_VALUE = String(KEPT_ROWS_BREAKING_GENERATION);

const schemaHashed = (schema: Schema.Top): Effect.Effect<string> =>
  Effect.map(
    Effect.promise(() =>
      crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(Schema.toJsonSchemaDocument(schema))),
      ),
    ),
    (digest) =>
      [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  );

export const keptRowsHash: Effect.Effect<string> = schemaHashed(keptRowSchemas);

interface KeptHashes {
  readonly whole: string;
  readonly kinds: ReadonlyMap<string, string>;
}

const keptHashes: Effect.Effect<KeptHashes> = Effect.all({
  whole: keptRowsHash,
  kinds: Effect.map(
    Effect.forEach(Object.entries(keptRowSchemas.fields), ([kind, schema]) =>
      Effect.map(schemaHashed(schema), (hash) => [kind, hash] as const),
    ),
    (hashed) => new Map(hashed),
  ),
});

const accountFolder = Effect.fn("host/localDatabaseFolder")(function* (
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

function outboxKeptAtAdded(connection: LocalDatabaseConnection): void {
  const columns = connection.prepare("PRAGMA table_info(outbox)").all();

  if (!columns.some((column) => column.name === "kept_at"))
    connection.exec("ALTER TABLE outbox ADD COLUMN kept_at INTEGER;");
}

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

function metaValue(connection: LocalDatabaseConnection, key: string): string | undefined {
  const [stored] = connection.prepare("SELECT value FROM meta WHERE key = ?").all(key);
  const value = stored?.value;

  return Predicate.isString(value) ? value : undefined;
}

function kindHashesStored(connection: LocalDatabaseConnection): ReadonlyMap<string, string> {
  return new Map(
    decodeStoredHashes(connection.prepare("SELECT key, value FROM meta").all()).flatMap(
      ({ key, value }) =>
        key.startsWith(KIND_HASH_PREFIX) ? [[key.slice(KIND_HASH_PREFIX.length), value]] : [],
    ),
  );
}

function kindHashesTrusted(
  connection: LocalDatabaseConnection,
  hashes: KeptHashes,
): ReadonlyMap<string, string> {
  const leftByOlderBuild = metaValue(connection, META_KEY.SCHEMA_HASH);

  if (leftByOlderBuild === undefined) return kindHashesStored(connection);

  return leftByOlderBuild === hashes.whole ? hashes.kinds : new Map();
}

function keptRowsUpgraded(connection: LocalDatabaseConnection, unchanged: readonly string[]): void {
  const kinds = JSON.stringify(unchanged);

  const reads = JSON.stringify(
    Object.values(KEPT_LIST).flatMap(({ name, kind }) => (unchanged.includes(kind) ? [name] : [])),
  );

  const gone = connection.prepare("DELETE FROM row WHERE kind = ? AND key = ?");

  for (const { kind, key, row } of decodeStoredRows(
    connection.prepare(ROWS_OF_OTHER_KINDS).all(kinds),
  )) {
    if (!keptRowStands(kind, row)) gone.run(kind, key);
  }

  connection.prepare(HELD_WITHOUT_ROW_GONE).run(kinds);
  connection.prepare(OTHER_READS_READ_AGAIN_WHOLE).run(reads);
}

function keptRowsReconciled(connection: LocalDatabaseConnection, hashes: KeptHashes): void {
  if (keptRowsBroken(metaValue(connection, META_KEY.ROWS_GENERATION))) {
    connection.exec(CLEAR_CACHED_LISTS);
  } else {
    const stored = kindHashesTrusted(connection, hashes);
    const every = new Set([...stored.keys(), ...hashes.kinds.keys()]);
    const unchanged = [...every].filter((kind) => stored.get(kind) === hashes.kinds.get(kind));

    if (unchanged.length < every.size) keptRowsUpgraded(connection, unchanged);
  }

  connection
    .prepare("DELETE FROM meta WHERE key = ? OR substr(key, 1, ?) = ?")
    .run(META_KEY.SCHEMA_HASH, KIND_HASH_PREFIX.length, KIND_HASH_PREFIX);

  const meta = connection.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)");

  for (const [kind, hash] of hashes.kinds) meta.run(`${KIND_HASH_PREFIX}${kind}`, hash);
  meta.run(META_KEY.ROWS_GENERATION, KEPT_ROWS_GENERATION_VALUE);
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

function prepared(connection: LocalDatabaseConnection, hashes: KeptHashes): void {
  connection.exec("PRAGMA journal_mode = WAL;");
  connection.exec("PRAGMA synchronous = NORMAL;");
  connection.exec("PRAGMA temp_store = MEMORY;");
  inTransaction(connection, () => {
    unsizedHeldReadSized(connection);
    connection.exec(CREATE_TABLES);
    connection.exec("DELETE FROM held_read WHERE size = 0;");
    outboxKeptAtAdded(connection);
    keptRowsReconciled(connection, hashes);
  });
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
  const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });

  yield* Effect.gen(function* () {
    yield* fileSystem.makeDirectory(folder, { recursive: true, mode: FOLDER_MODE });
    yield* fileSystem.chmod(folder, FOLDER_MODE);

    if (!(yield* fileSystem.exists(file)))
      yield* fileSystem.writeFile(file, new Uint8Array(), { flag: "wx", mode: FILE_MODE });
    yield* fileSystem.chmod(file, FILE_MODE);
  }).pipe(Effect.mapError(failed));

  return yield* Effect.acquireRelease(
    Effect.try({
      try: () => {
        const connection = driver.open(file);

        try {
          prepared(connection, hashes);
        } catch (cause) {
          connection.close();
          throw cause;
        }

        return connection;
      },
      catch: failed,
    }),
    (connection) => Effect.sync(() => connection.close()),
  );
});

function storeSized(
  sized: (() => Promise<KeptStoreSize>) | undefined,
  accountId: string,
): Effect.Effect<KeptStoreSize, LocalDatabaseFailed> | undefined {
  if (sized === undefined) return undefined;

  return Effect.tryPromise({
    try: sized,
    catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
  });
}

function unkeptSwitched(keeps: KeepsKind): readonly StoredKind["name"][] {
  return [...DEVICE_KEPT_KINDS].filter((name) => !keeps(name));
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

const wordsOpened = (opening: () => Promise<KeptWordsDatabase>) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const opened = parkedWords(opening);
      opened.catch(() => undefined);

      return opened;
    }),
    (opened) =>
      Effect.promise(() =>
        opened.then(
          (words) => words.close(),
          () => undefined,
        ),
      ),
  );

function parkingOver(parkings: readonly Promise<Parking | undefined>[]): Parking {
  const each = (step: (parking: Parking) => Promise<void>) => async () => {
    await Promise.all(
      parkings.map(async (opening) => {
        const parking = await opening.catch(() => undefined);

        if (parking !== undefined) await step(parking);
      }),
    );
  };

  return { park: each((parking) => parking.park()), resume: each((parking) => parking.resume()) };
}

export interface KeptWordsPlace {
  readonly place: string;
  readonly open?: ((file: string) => Promise<KeptWordsDatabase>) | undefined;
}

export function unkeptCollectionsDropped(
  database: KeptCollectionsDatabase,
  accountId: string,
): Effect.Effect<void, LocalDatabaseFailed> {
  return retiredCollectionsDropped(database.generations, accountId, [...DEVICE_KEPT_KINDS]);
}

export const keptCollectionsAt = Effect.fn("host/keptCollectionsAt")(function* (
  collections: KeptCollectionsDriver,
  place: string,
  accountId: string,
  keeps: KeepsKind,
  wordsAt?: KeptWordsPlace,
): Effect.fn.Return<KeptCollections, LocalDatabaseFailed, Scope.Scope> {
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

  const wordsParked =
    wordsAt === undefined || wordsOpen === undefined
      ? undefined
      : yield* wordsOpened(() => wordsOpen(wordsAt.place));

  return {
    keep,
    readNow: opened.readNow,
    words:
      wordsParked === undefined
        ? keptWordsInMemory()
        : keptWordsOnceOpen(wordsParked.then(keptWordsThrough)),
    retired: retiredCollectionsDropped(opened.generations, accountId, [
      ...RETIRED_STORED,
      ...unkeptSwitched(keeps),
    ]),
    settled: claimsSettled(opened.generations, accountId),
    heldRows: collections.heldRows,
    parking: parkingOver([Promise.resolve(opened.parking), wordsParked ?? NOT_PARKED]),
    sized: storeSized(opened.sized, accountId),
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

export const openKeptCollections = Effect.fn("host/openKeptCollections")(function* (
  stateRoot: string,
  accountId: string,
  keeps: KeepsKind,
): Effect.fn.Return<
  KeptCollections | undefined,
  LocalDatabaseFailed,
  LocalDatabaseDriver | FileSystem.FileSystem | Path.Path | Scope.Scope
> {
  const { collections, words, away } = yield* LocalDatabaseDriver;

  if (collections === undefined) return undefined;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* accountFolder(stateRoot, accountId);
  const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });

  const removed = (names: readonly string[]) =>
    Effect.forEach(names.flatMap(sqliteFilesOf), (name) =>
      fileSystem.remove(path.join(folder, name), { force: true }),
    );

  if (keepsNoKind(collections.kept, keeps)) {
    const file = path.join(folder, COLLECTIONS_FILE);

    yield* removed(KEPT_FILES).pipe(
      Effect.catch(() =>
        Effect.flatMap(fileSystem.exists(file), (there) =>
          there
            ? Effect.scoped(
                Effect.flatMap(
                  Effect.acquireRelease(
                    Effect.tryPromise(() => collections.open(file)),
                    (database) => Effect.promise(() => database.close()),
                  ),
                  (database) => unkeptCollectionsDropped(database, accountId),
                ),
              )
            : Effect.void,
        ),
      ),
      Effect.mapError(failed),
    );

    return undefined;
  }

  const placedFile = (name: string) =>
    Effect.gen(function* () {
      const file = path.join(folder, name);

      if (!(yield* fileSystem.exists(file)))
        yield* fileSystem.writeFile(file, new Uint8Array(), { flag: "wx", mode: FILE_MODE });
      yield* fileSystem.chmod(file, FILE_MODE);

      return file;
    }).pipe(Effect.mapError(failed));

  const file = yield* placedFile(COLLECTIONS_FILE);

  const wordsFile = keepsInboxWords(collections.kept, keeps)
    ? yield* placedFile(WORDS_FILE).pipe(Effect.option)
    : yield* removed([WORDS_FILE]).pipe(
        Effect.catch(() => Effect.logWarning("the Inbox's unkept words store was not removed")),
        Effect.as(Option.none<string>()),
      );

  const kept = yield* keptCollectionsAt(
    collections,
    file,
    accountId,
    keeps,
    Option.isNone(wordsFile) ? undefined : { place: wordsFile.value, open: words },
  );

  const unparked =
    away === undefined || kept.parking === undefined
      ? Effect.void
      : yield* awayFollowed(away, kept.parking);

  return { ...kept, unparked };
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
