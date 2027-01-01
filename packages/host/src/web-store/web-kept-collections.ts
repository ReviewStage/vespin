import { PRODUCT_KEPT_OPEN_FAILURE, type ProductKeptOpenFailure } from "@repo/features/analytics";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type { BrowserWASQLiteDatabase } from "@tanstack/browser-db-sqlite-persistence";
import { Duration, Effect, Option, Schema, type Scope } from "effect";
import type { QueuesUsedAgain } from "../account-database.js";
import { type Closable, earlyOpenings } from "../early-openings.js";
import { keptInMemoryCounted, keptOpenFailureOf } from "../kept-openings.js";
import {
  type AccountDatabase,
  type KeptCollections,
  type KeptCollectionsDatabase,
  type KeptKinds,
  type KeptWordsDatabase,
  keepsInboxWords,
  keepsNoKind,
  keptCollectionsAt,
  type LocalDatabaseFailed,
  warmStringCollation,
} from "../local-database.js";
import {
  SQLITE_STORE,
  type StorageTelemetry,
  storageTelemetry,
  timed,
} from "../storage-telemetry.js";

export const WEB_HELD_ROWS = 20_000;

const ACCOUNTS_FOLDER = "vc";

export const DATABASE_FILE = "c.sqlite";

export const WORDS_FILE = "w.sqlite";

const ACCOUNT_FILE = "a.sqlite";

const TAB_QUEUES_USED = "a.tab-queues-used";

const SIDECARS = ["", "-journal", "-wal", "-shm"] as const;

export const OPEN_TIMEOUT = Duration.seconds(10);

const PROBE_TIMEOUT = Duration.seconds(1);

const KEPT_ACCOUNT_KEY = "app.kept.account";

const KEPT_WORDS_KEY = "app.kept.words";

const ACCOUNT_DATABASE_KEY = "app.kept.database";

const ACCOUNT_DATABASE_ON = "account";

export const KEPT_MEMORY_KEYS = [KEPT_ACCOUNT_KEY, KEPT_WORDS_KEY, ACCOUNT_DATABASE_KEY] as const;

const EARLY_CLOSE_WAIT = Duration.sum(OPEN_TIMEOUT, Duration.seconds(5));

type KeptStore = typeof SQLITE_STORE.COLLECTIONS | typeof SQLITE_STORE.WORDS;

const decodeWorkerFailure = Schema.decodeUnknownOption(
  Schema.Struct({
    workerErrorName: Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9]{0,63}$/u)),
  }),
);

interface AccountFolder {
  readonly getFileHandle: (
    name: string,
    options: { readonly create: boolean },
  ) => Promise<{ readonly kind: string }>;
  readonly removeEntry: (name: string, options: { readonly recursive: boolean }) => Promise<void>;
}

interface AccountsFolder extends AccountFolder {
  readonly keys: () => AsyncIterable<string>;
  readonly getDirectoryHandle: (
    name: string,
    options: { readonly create: boolean },
  ) => Promise<AccountFolder>;
}

interface CollectionsRoot {
  readonly getDirectoryHandle: (
    name: string,
    options: { readonly create: boolean },
  ) => Promise<AccountsFolder>;
}

interface KeptEarly {
  readonly forgone: (keptAccountId?: string) => Promise<void>;
  readonly remembered: (accountId: string, wordsKept: boolean) => void;
  readonly forgotten: () => void;
}

export interface CollectionsDisk {
  readonly root: () => Promise<CollectionsRoot>;
  readonly open: (path: string, telemetry: StorageTelemetry) => Promise<KeptCollectionsDatabase>;
  readonly words?: (path: string, telemetry: StorageTelemetry) => Promise<KeptWordsDatabase>;
  readonly account?: (path: string, telemetry: StorageTelemetry) => Promise<AccountDatabase>;
  readonly early?: KeptEarly;
}

export interface RawDisk<Raw extends Closable> {
  readonly root: () => Promise<CollectionsRoot>;
  readonly raw: (path: string) => Promise<Raw>;
  readonly collections: (raw: Raw, telemetry: StorageTelemetry) => Promise<KeptCollectionsDatabase>;
  readonly words: (raw: Raw, telemetry: StorageTelemetry) => Promise<KeptWordsDatabase>;
  readonly account: (raw: Raw, telemetry: StorageTelemetry) => Promise<AccountDatabase>;
}

export type AccountMemory = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function accountDatabaseChosen(memory: AccountMemory): boolean {
  return stored(() => memory.getItem(ACCOUNT_DATABASE_KEY)) === ACCOUNT_DATABASE_ON;
}

export function chooseAccountDatabase(memory: AccountMemory, on: boolean): void {
  stored(() => {
    if (on) memory.setItem(ACCOUNT_DATABASE_KEY, ACCOUNT_DATABASE_ON);
    else memory.removeItem(ACCOUNT_DATABASE_KEY);
  });
}

export type WhileUnheld = (accountId: string, remove: () => Promise<void>) => Promise<void>;

function databasePath(accountId: string, file = DATABASE_FILE): string {
  return `${ACCOUNTS_FOLDER}/${accountId}/${file}`;
}

function accountPaths(accountId: string, wordsKept = true): readonly string[] {
  return wordsKept
    ? [databasePath(accountId), databasePath(accountId, WORDS_FILE)]
    : [databasePath(accountId)];
}

function pathsEarly(
  accountId: string,
  wordsKept: boolean,
  memory: AccountMemory,
): readonly string[] {
  return accountDatabaseChosen(memory)
    ? [databasePath(accountId, ACCOUNT_FILE)]
    : accountPaths(accountId, wordsKept);
}

function isGone(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "NotFoundError";
}

function unlessGone(cause: unknown): undefined {
  if (isGone(cause)) return undefined;
  throw cause;
}

function stored<A>(use: () => A): A | undefined {
  try {
    return use();
  } catch {
    return undefined;
  }
}

const HELD_ELSEWHERE = "another tab holds the account's kept store";

interface OpfsRaw {
  readonly database: BrowserWASQLiteDatabase;
  readonly close: () => Promise<void>;
}

const OPFS_RAW: RawDisk<OpfsRaw> = {
  root: () => navigator.storage.getDirectory(),
  raw: async (path) => {
    const opfs = await import("./web-kept-sqlite.js");
    const database = await opfs.opfsDatabase(path, Duration.toMillis(OPEN_TIMEOUT));

    return {
      database,
      close: async () => {
        await database.close?.();
      },
    };
  },
  collections: async ({ database }, telemetry) => {
    const opfs = await import("./web-kept-sqlite.js");

    return opfs.keptCollectionsIn(database, telemetry);
  },
  words: async ({ database }, telemetry) => {
    const opfs = await import("./web-kept-sqlite.js");

    return opfs.keptWordsIn(database, telemetry);
  },
  account: async ({ database }, telemetry) => {
    const opfs = await import("./web-kept-sqlite.js");

    return opfs.accountDatabaseIn(database, telemetry);
  },
};

export interface EarlyTerms {
  readonly free: (accountId: string) => Promise<boolean>;
  readonly expire: (unclaimed: () => void) => void;
}

export function earlyDisk<Raw extends Closable>(
  disk: RawDisk<Raw>,
  memory: AccountMemory,
  terms: EarlyTerms,
): CollectionsDisk {
  const remembered = stored(() => memory.getItem(KEPT_ACCOUNT_KEY)) ?? null;
  const free = remembered === null ? Promise.resolve(false) : terms.free(remembered);

  const wordsRemembered = stored(() => memory.getItem(KEPT_WORDS_KEY)) === remembered;

  const early = earlyOpenings(
    remembered === null ? [] : pathsEarly(remembered, wordsRemembered, memory),
    (place) =>
      free.then((isFree) => (isFree ? disk.raw(place) : Promise.reject(new Error(HELD_ELSEWHERE)))),
  );

  terms.expire(() => void early.forgone());

  const raw = (path: string) => {
    const opening = early.taken(path);

    return opening === undefined ? disk.raw(path) : opening.catch(() => disk.raw(path));
  };

  return {
    root: disk.root,
    open: async (path, telemetry) => {
      const opening = raw(path);
      warmStringCollation();

      return disk.collections(await opening, telemetry);
    },
    words: async (path, telemetry) => disk.words(await raw(path), telemetry),
    account: async (path, telemetry) => disk.account(await raw(path), telemetry),
    early: {
      forgone: (keptAccountId) =>
        early.forgone(
          new Set(
            keptAccountId === undefined
              ? []
              : [...accountPaths(keptAccountId), databasePath(keptAccountId, ACCOUNT_FILE)],
          ),
        ),
      remembered: (accountId, wordsKept) =>
        stored(() => {
          memory.setItem(KEPT_ACCOUNT_KEY, accountId);

          if (wordsKept) memory.setItem(KEPT_WORDS_KEY, accountId);
          else memory.removeItem(KEPT_WORDS_KEY);
        }),
      forgotten: () =>
        stored(() => {
          memory.removeItem(KEPT_ACCOUNT_KEY);
          memory.removeItem(KEPT_WORDS_KEY);
        }),
    },
  };
}

export function opfsDisk(
  memory: AccountMemory,
  free: (accountId: string) => Promise<boolean>,
): CollectionsDisk {
  return earlyDisk(OPFS_RAW, memory, {
    free,
    expire: (unclaimed) => {
      setTimeout(unclaimed, Duration.toMillis(OPEN_TIMEOUT));
    },
  });
}

export interface OpfsStorage {
  readonly getDirectory: () => Promise<CollectionsRoot>;
}

export async function usableOpfsDisk(
  storage: OpfsStorage | undefined,
  memory: AccountMemory,
  free: (accountId: string) => Promise<boolean>,
): Promise<CollectionsDisk | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const probed = Promise.resolve()
    .then(() => storage?.getDirectory())
    .then(
      () => storage !== undefined,
      () => false,
    );

  const usable = await Promise.race([
    probed,
    new Promise<boolean>((settle) => {
      timer = setTimeout(() => settle(false), Duration.toMillis(PROBE_TIMEOUT));
    }),
  ]).finally(() => clearTimeout(timer));

  return usable ? opfsDisk(memory, free) : undefined;
}

export async function forgetAccountFolders(
  disk: Pick<CollectionsDisk, "root"> | undefined,
  forgotten: (accountId: string) => boolean,
  whileUnheld: WhileUnheld,
): Promise<void> {
  const root = await disk?.root().catch(() => undefined);

  if (root === undefined) return;

  const folder = await root
    .getDirectoryHandle(ACCOUNTS_FOLDER, { create: false })
    .catch(unlessGone);

  if (folder === undefined) return;
  const accounts: string[] = [];

  for await (const accountId of folder.keys()) if (forgotten(accountId)) accounts.push(accountId);

  await Promise.all(
    accounts.map((accountId) =>
      whileUnheld(accountId, async () => {
        await folder.removeEntry(accountId, { recursive: true }).catch(unlessGone);
      }),
    ),
  );
}

export interface AccountFiles {
  readonly open: () => Promise<AccountDatabase>;
  readonly beside: (file: string) => Promise<KeptWordsDatabase | undefined>;
  readonly stands: () => Promise<boolean>;
  readonly removed: () => Promise<void>;
  readonly tabQueuesUsed: QueuesUsedAgain & { readonly mark: () => Promise<void> };
}

export function accountFilesOn(
  disk: CollectionsDisk | undefined,
  accountId: string,
  telemetry: StorageTelemetry,
): AccountFiles | undefined {
  const opened = disk?.account;

  if (disk === undefined || opened === undefined) return undefined;

  const folder = async () => {
    const accounts = await (await disk.root()).getDirectoryHandle(ACCOUNTS_FOLDER, {
      create: false,
    });

    return accounts.getDirectoryHandle(accountId, { create: false });
  };

  const stands = async (file: string) => {
    const handle = await folder()
      .then((found) => found.getFileHandle(file, { create: false }))
      .catch(unlessGone);

    return handle !== undefined;
  };

  return {
    open: () => opened(databasePath(accountId, ACCOUNT_FILE), telemetry),
    stands: () => stands(ACCOUNT_FILE),
    beside: async (file) =>
      (await stands(file)) ? disk.words?.(databasePath(accountId, file), telemetry) : undefined,
    removed: async () => {
      const found = await folder().catch(unlessGone);

      for (const sidecar of SIDECARS) {
        await found
          ?.removeEntry(`${ACCOUNT_FILE}${sidecar}`, { recursive: false })
          .catch(unlessGone);
      }
    },
    tabQueuesUsed: {
      mark: async () => {
        await (await folder()).getFileHandle(TAB_QUEUES_USED, { create: true });
      },
      marked: () => stands(TAB_QUEUES_USED),
      cleared: async () => {
        await (await folder()).removeEntry(TAB_QUEUES_USED, { recursive: false }).catch(unlessGone);
      },
    },
  };
}

const openedWithin = <Database extends { readonly close: () => Promise<void> }>(
  store: KeptStore,
  open: () => Promise<Database>,
  telemetry: StorageTelemetry,
  counted: (reason: ProductKeptOpenFailure) => Effect.Effect<void> = () => Effect.void,
): Effect.Effect<Option.Option<Database>> =>
  Effect.tryPromise({
    try: async (signal) => {
      const database = await timed(open, (timing) => telemetry.opened(store, timing));

      if (signal.aborted) {
        await database.close();
        throw signal.reason;
      }

      return database;
    },
    catch: (cause) => cause,
  }).pipe(
    Effect.timeout(OPEN_TIMEOUT),
    Effect.map(Option.some),
    Effect.tapError((failure) => counted(keptOpenFailureOf(failure))),
    Effect.catch((failure) =>
      Effect.as(
        reportUnexpected(
          "the kept store did not open",
          {
            store,
            cause: failureKind(failure),
            inWorker: Option.getOrUndefined(decodeWorkerFailure(failure))?.workerErrorName,
          },
          failure,
        ),
        Option.none(),
      ),
    ),
  );

export const earlyForgone = (
  disk: CollectionsDisk | undefined,
  keptAccountId?: string,
): Effect.Effect<void> =>
  Effect.promise(async () => {
    await disk?.early?.forgone(keptAccountId);
  }).pipe(Effect.timeoutOption(EARLY_CLOSE_WAIT), Effect.asVoid);

export const webKeptCollections = (
  disk: CollectionsDisk | undefined,
  kept: KeptKinds,
  accountId: string,
): Effect.Effect<KeptCollections | undefined, LocalDatabaseFailed, Scope.Scope> =>
  Effect.gen(function* () {
    if (keepsNoKind(kept)) return undefined;

    if (disk === undefined) {
      yield* keptInMemoryCounted(PRODUCT_KEPT_OPEN_FAILURE.OTHER);

      return undefined;
    }

    const path = databasePath(accountId);

    const wordsKept = keepsInboxWords(kept);
    const openWords = wordsKept ? disk.words : undefined;
    const telemetry = yield* storageTelemetry;

    const [opening, words] = yield* Effect.all(
      [
        openedWithin(
          SQLITE_STORE.COLLECTIONS,
          () => disk.open(path, telemetry),
          telemetry,
          keptInMemoryCounted,
        ),
        openWords === undefined
          ? Effect.succeedNone
          : openedWithin(
              SQLITE_STORE.WORDS,
              () => openWords(databasePath(accountId, WORDS_FILE), telemetry),
              telemetry,
            ),
      ],
      { concurrency: "unbounded" },
    );

    if (Option.isNone(opening)) {
      if (Option.isSome(words)) yield* Effect.promise(() => words.value.close());
      yield* Effect.logWarning(
        "the kept collections' store did not open, so stored kinds stay in memory",
      );

      return undefined;
    }

    if (openWords !== undefined && Option.isNone(words)) {
      yield* Effect.logWarning("the kept words' store did not open, so they stay in memory");
    }

    if (Option.isSome(words))
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => words.value.close().catch(() => undefined)),
      );

    const database = opening.value;
    disk.early?.remembered(accountId, wordsKept);

    return yield* keptCollectionsAt(
      { open: () => Promise.resolve(database), kept, heldRows: WEB_HELD_ROWS },
      path,
      accountId,
      wordsKept
        ? {
            place: databasePath(accountId, WORDS_FILE),
            open: Option.isSome(words)
              ? () => Promise.resolve({ ...words.value, close: () => Promise.resolve() })
              : undefined,
          }
        : undefined,
    );
  });
