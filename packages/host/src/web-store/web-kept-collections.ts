import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import type { BrowserWASQLiteDatabase } from "@tanstack/browser-db-sqlite-persistence";
import { Duration, Effect, Option, Schema, type Scope } from "effect";
import { type Closable, earlyOpenings } from "../early-openings.js";
import {
  type KeepsKind,
  type KeptCollections,
  type KeptCollectionsDatabase,
  type KeptKinds,
  type KeptWordsDatabase,
  keepsInboxWords,
  keepsNoKind,
  keptCollectionsAt,
  type LocalDatabaseFailed,
  sqliteFilesOf,
  unkeptCollectionsDropped,
  warmStringCollation,
} from "../local-database.js";

const WEB_HELD_ROWS = 20_000;

const ACCOUNTS_FOLDER = "vc";

export const DATABASE_FILE = "c.sqlite";

const WORDS_FILE = "w.sqlite";

export const OPEN_TIMEOUT = Duration.seconds(10);

const PROBE_TIMEOUT = Duration.seconds(1);

const KEPT_ACCOUNT_KEY = "app.kept.account";

const KEPT_WORDS_KEY = "app.kept.words";

export const KEPT_MEMORY_KEYS = [KEPT_ACCOUNT_KEY, KEPT_WORDS_KEY] as const;

const EARLY_CLOSE_WAIT = Duration.sum(OPEN_TIMEOUT, Duration.seconds(5));

const KEPT_STORE = {
  COLLECTIONS: "collections",
  WORDS: "words",
  SWITCHED_OFF: "switched-off collections",
} as const;

type KeptStore = (typeof KEPT_STORE)[keyof typeof KEPT_STORE];

const decodeWorkerFailure = Schema.decodeUnknownOption(
  Schema.Struct({
    workerErrorName: Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9]{0,63}$/u)),
  }),
);

interface AccountFolder {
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
  readonly wordsForgone: (accountId: string) => Promise<void>;
  readonly remembered: (accountId: string, wordsKept: boolean) => void;
  readonly forgotten: () => void;
}

export interface CollectionsDisk {
  readonly root: () => Promise<CollectionsRoot>;
  readonly open: (path: string) => Promise<KeptCollectionsDatabase>;
  readonly words?: (path: string) => Promise<KeptWordsDatabase>;
  readonly early?: KeptEarly;
}

export interface RawDisk<Raw extends Closable> {
  readonly root: () => Promise<CollectionsRoot>;
  readonly raw: (path: string) => Promise<Raw>;
  readonly collections: (raw: Raw) => Promise<KeptCollectionsDatabase>;
  readonly words: (raw: Raw) => Promise<KeptWordsDatabase>;
}

export type AccountMemory = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type WhileUnheld = (accountId: string, remove: () => Promise<void>) => Promise<void>;

function databasePath(accountId: string, file = DATABASE_FILE): string {
  return `${ACCOUNTS_FOLDER}/${accountId}/${file}`;
}

function accountPaths(accountId: string, wordsKept = true): readonly string[] {
  return wordsKept
    ? [databasePath(accountId), databasePath(accountId, WORDS_FILE)]
    : [databasePath(accountId)];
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
  collections: async ({ database }) => {
    const opfs = await import("./web-kept-sqlite.js");

    return opfs.keptCollectionsIn(database);
  },
  words: async ({ database }) => {
    const opfs = await import("./web-kept-sqlite.js");

    return opfs.keptWordsIn(database);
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
    remembered === null ? [] : accountPaths(remembered, wordsRemembered),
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
    open: async (path) => {
      const opening = raw(path);
      warmStringCollation();

      return disk.collections(await opening);
    },
    words: async (path) => disk.words(await raw(path)),
    early: {
      forgone: (keptAccountId) =>
        early.forgone(new Set(keptAccountId === undefined ? [] : accountPaths(keptAccountId))),
      wordsForgone: (accountId) => early.closed(databasePath(accountId, WORDS_FILE)),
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

async function wordsForgotten(
  disk: CollectionsDisk,
  accountId: string,
  signal: AbortSignal,
): Promise<void> {
  await disk.early?.wordsForgone(accountId);
  const root = await disk.root();

  const account = await root
    .getDirectoryHandle(ACCOUNTS_FOLDER, { create: false })
    .then((folder) => folder.getDirectoryHandle(accountId, { create: false }))
    .catch(unlessGone);

  signal.throwIfAborted();

  await Promise.all(
    sqliteFilesOf(WORDS_FILE).map((name) =>
      account?.removeEntry(name, { recursive: false }).catch(unlessGone),
    ),
  );
}

const openedWithin = <Database extends { readonly close: () => Promise<void> }>(
  store: KeptStore,
  open: () => Promise<Database>,
): Effect.Effect<Option.Option<Database>> =>
  Effect.tryPromise({
    try: async (signal) => {
      const database = await open();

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
    Effect.catch((failure) =>
      Effect.as(
        reportUnexpected("the kept store did not open", {
          store,
          cause: failureKind(failure),
          inWorker: Option.getOrUndefined(decodeWorkerFailure(failure))?.workerErrorName,
        }),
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
  keeps: KeepsKind,
  accountId: string,
): Effect.Effect<KeptCollections | undefined, LocalDatabaseFailed, Scope.Scope> =>
  Effect.gen(function* () {
    if (disk === undefined) return undefined;
    const path = databasePath(accountId);

    if (keepsNoKind(kept, keeps)) {
      disk.early?.forgotten();
      yield* earlyForgone(disk);

      const forgotten = yield* Effect.promise(() =>
        forgetAccountFolders(
          disk,
          (other) => other === accountId,
          (_, remove) => remove(),
        ).then(
          () => true,
          () => false,
        ),
      ).pipe(Effect.timeoutOption(OPEN_TIMEOUT));

      if (Option.getOrElse(forgotten, () => false)) return undefined;
      const opening = yield* openedWithin(KEPT_STORE.SWITCHED_OFF, () => disk.open(path));

      if (Option.isNone(opening)) {
        yield* Effect.logWarning("the kept collections of switched-off families were not cleared");

        return undefined;
      }

      yield* unkeptCollectionsDropped(opening.value, accountId).pipe(
        Effect.ensuring(Effect.promise(() => opening.value.close())),
      );

      return undefined;
    }

    const wordsKept = keepsInboxWords(kept, keeps);
    const openWords = wordsKept ? disk.words : undefined;

    if (!wordsKept) {
      const forgotten = yield* Effect.tryPromise((signal) =>
        wordsForgotten(disk, accountId, signal),
      ).pipe(
        Effect.timeoutOption(OPEN_TIMEOUT),
        Effect.map(Option.isSome),
        Effect.catch(() => Effect.succeed(false)),
      );

      if (!forgotten) yield* Effect.logWarning("the Inbox's unkept words store was not removed");
    }

    const [opening, words] = yield* Effect.all(
      [
        openedWithin(KEPT_STORE.COLLECTIONS, () => disk.open(path)),
        openWords === undefined
          ? Effect.succeedNone
          : openedWithin(KEPT_STORE.WORDS, () => openWords(databasePath(accountId, WORDS_FILE))),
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

    const database = opening.value;
    disk.early?.remembered(accountId, wordsKept);

    return yield* keptCollectionsAt(
      { open: () => Promise.resolve(database), kept, heldRows: WEB_HELD_ROWS },
      path,
      accountId,
      keeps,
      wordsKept
        ? {
            place: databasePath(accountId, WORDS_FILE),
            open: Option.isSome(words) ? () => Promise.resolve(words.value) : undefined,
          }
        : undefined,
    );
  });
