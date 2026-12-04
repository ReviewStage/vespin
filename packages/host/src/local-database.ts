import { AUTOMATIONS_READ } from "@repo/features/automation-live";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import {
  agentSectionEntrySchema,
  taskSectionEntrySchema,
  taskSectionSchema,
} from "@repo/features/task-section-wire";
import { repositoryPinSchema } from "@repo/features/task-wire";
import { WORKSPACE_INVITATIONS_READ, WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { workspaceSchema } from "@repo/features/workspace-wire";
import type { KeepCollection, StoredKind } from "@repo/sync";
import { Context, Data, Effect, Option, Path, Schema, type Scope } from "effect";
import * as FileSystem from "effect/FileSystem";
import { placedInboxItemSchema } from "./inbox-collections.js";
import {
  type KeptWords,
  type KeptWordsDatabase,
  keptWordsIn,
  keptWordsInMemory,
  keptWordsOnceOpen,
} from "./kept-words.js";

const ACCOUNTS_FOLDER = "accounts";

const DATABASE_FILE = "local.sqlite";

const COLLECTIONS_FILE = "collections.sqlite";

const WORDS_FILE = "words.sqlite";

const FOLDER_MODE = 0o700;

const FILE_MODE = 0o600;

export const META_KEY = {
  SCHEMA_HASH: "schemaHash",
} as const;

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
CREATE TABLE IF NOT EXISTS held_read (
  read TEXT NOT NULL,
  key TEXT NOT NULL,
  version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  json TEXT NOT NULL,
  PRIMARY KEY (read, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
`;

const CLEAR_CACHED_LISTS = `
DELETE FROM row;
DELETE FROM held;
DELETE FROM cursor;
`;

const keptRowsSchema = Schema.Struct({
  taskList: TASK_LIST_READ.rows,
  sections: Schema.Array(taskSectionSchema),
  sectionEntries: Schema.Array(taskSectionEntrySchema),
  agentSectionEntries: Schema.Array(agentSectionEntrySchema),
  pins: Schema.Array(repositoryPinSchema),
  workspaces: Schema.Array(workspaceSchema),
  members: WORKSPACE_MEMBERS_READ.rows,
  invitations: WORKSPACE_INVITATIONS_READ.rows,
  automations: AUTOMATIONS_READ.rows,
  inbox: Schema.Array(placedInboxItemSchema),
});

const KEPT_ROWS_GENERATION = 2;

export type LocalDatabaseValue = null | number | bigint | string | Uint8Array;

export interface LocalDatabaseStatement {
  readonly run: (...parameters: readonly LocalDatabaseValue[]) => void;
  readonly all: (
    ...parameters: readonly LocalDatabaseValue[]
  ) => readonly Readonly<Record<string, LocalDatabaseValue>>[];
}

export interface LocalDatabaseConnection {
  readonly exec: (sql: string) => void;
  readonly prepare: (sql: string) => LocalDatabaseStatement;
  readonly close: () => void;
}

export interface KeptCollectionsDatabase {
  readonly keep: (stored: StoredKind) => KeepCollection;
  readonly close: () => Promise<void>;
  readonly generations?: CacheGenerations | undefined;
}

export interface CacheGenerations {
  readonly claimCacheGeneration?: (collectionId: string) => Promise<{ readonly claimId: string }>;
  readonly rotateCacheGeneration?: (
    collectionId: string,
    claimId: string,
  ) => Promise<{ readonly claimId: string }>;
  readonly releaseCacheGenerationClaim?: (claimId: string) => Promise<void>;
}

const RETIRED_STORED = ["inboxItem"] as const;

export interface LocalDatabaseDriverSeam {
  readonly open: (file: string) => LocalDatabaseConnection;
  readonly collections?: (file: string) => Promise<KeptCollectionsDatabase>;
  readonly words?: (file: string) => Promise<KeptWordsDatabase>;
}

export type { KeptWordsDatabase } from "./kept-words.js";

export interface KeptCollections {
  readonly keep: KeptCollectionsDatabase["keep"];
  readonly words: KeptWords;
  readonly retired: Effect.Effect<void, LocalDatabaseFailed>;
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

export const keptRowsHash: Effect.Effect<string> = Effect.map(
  Effect.promise(() =>
    crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify({
          generation: KEPT_ROWS_GENERATION,
          rows: Schema.toJsonSchemaDocument(keptRowsSchema),
        }),
      ),
    ),
  ),
  (digest) =>
    [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
);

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

function unsizedHeldReadDropped(connection: LocalDatabaseConnection): void {
  const columns = connection.prepare("PRAGMA table_info(held_read)").all();

  if (columns.length > 0 && !columns.some((column) => column.name === "size"))
    connection.exec("DROP TABLE held_read;");
}

function prepared(connection: LocalDatabaseConnection, hash: string): void {
  connection.exec("PRAGMA journal_mode = WAL;");
  connection.exec("PRAGMA synchronous = NORMAL;");
  connection.exec("BEGIN IMMEDIATE;");

  try {
    unsizedHeldReadDropped(connection);
    connection.exec(CREATE_TABLES);
    connection.exec("DELETE FROM held_read WHERE size = 0;");
    outboxKeptAtAdded(connection);

    const [stored] = connection
      .prepare("SELECT value FROM meta WHERE key = ?")
      .all(META_KEY.SCHEMA_HASH);

    if (stored?.value !== hash) {
      connection.exec(CLEAR_CACHED_LISTS);
      connection
        .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)")
        .run(META_KEY.SCHEMA_HASH, hash);
    }

    connection.exec("COMMIT;");
  } catch (cause) {
    connection.exec("ROLLBACK;");
    throw cause;
  }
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
  const hash = yield* keptRowsHash;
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
          prepared(connection, hash);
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

function retiredCollectionsDropped(
  generations: CacheGenerations | undefined,
  accountId: string,
): Effect.Effect<void, LocalDatabaseFailed> {
  if (
    generations?.claimCacheGeneration === undefined ||
    generations.rotateCacheGeneration === undefined ||
    generations.releaseCacheGenerationClaim === undefined
  )
    return Effect.void;

  return Effect.tryPromise({
    try: async () => {
      for (const name of RETIRED_STORED) {
        const claim = await generations.claimCacheGeneration?.(name);

        if (claim === undefined) continue;
        const rotated = await generations.rotateCacheGeneration?.(name, claim.claimId);

        if (rotated !== undefined) await generations.releaseCacheGenerationClaim?.(rotated.claimId);
      }
    },
    catch: (cause) => new LocalDatabaseFailed({ accountId, cause }),
  });
}

export const openKeptCollections = Effect.fn("host/openKeptCollections")(function* (
  stateRoot: string,
  accountId: string,
): Effect.fn.Return<
  KeptCollections | undefined,
  LocalDatabaseFailed,
  LocalDatabaseDriver | FileSystem.FileSystem | Path.Path | Scope.Scope
> {
  const { collections, words } = yield* LocalDatabaseDriver;

  if (collections === undefined) return undefined;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* accountFolder(stateRoot, accountId);
  const failed = (cause: unknown) => new LocalDatabaseFailed({ accountId, cause });

  const placedFile = (name: string) =>
    Effect.gen(function* () {
      const file = path.join(folder, name);

      if (!(yield* fileSystem.exists(file)))
        yield* fileSystem.writeFile(file, new Uint8Array(), { flag: "wx", mode: FILE_MODE });
      yield* fileSystem.chmod(file, FILE_MODE);

      return file;
    }).pipe(Effect.mapError(failed));

  const file = yield* placedFile(COLLECTIONS_FILE);

  const opened = yield* Effect.acquireRelease(
    Effect.tryPromise({ try: () => collections(file), catch: failed }),
    (database) => Effect.promise(() => database.close()),
  );

  const retired = retiredCollectionsDropped(opened.generations, accountId);

  if (words === undefined) return { keep: opened.keep, words: keptWordsInMemory(), retired };
  const wordsFile = yield* placedFile(WORDS_FILE).pipe(Effect.option);

  if (Option.isNone(wordsFile)) return { keep: opened.keep, words: keptWordsInMemory(), retired };

  const wordsDatabase = words(wordsFile.value);
  wordsDatabase.catch(() => undefined);

  yield* Effect.addFinalizer(() =>
    Effect.promise(() =>
      wordsDatabase.then(
        (database) => database.close(),
        () => undefined,
      ),
    ),
  );

  const keptWords = wordsDatabase.then(keptWordsIn);

  return { keep: opened.keep, words: keptWordsOnceOpen(keptWords), retired };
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
