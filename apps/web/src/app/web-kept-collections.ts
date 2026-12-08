import {
  type KeepsKind,
  type KeptCollections,
  type KeptCollectionsDatabase,
  type KeptKinds,
  type KeptWordsDatabase,
  keepsNoKind,
  keptCollectionsAt,
  type LocalDatabaseFailed,
  unkeptCollectionsDropped,
  warmStringCollation,
} from "@repo/host/local-database";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { Duration, Effect, Option, type Scope } from "effect";

const WEB_HELD_ROWS = 20_000;

const ACCOUNTS_FOLDER = "vespin-collections";

const DATABASE_FILE = "collections.sqlite";

const WORDS_FILE = "words.sqlite";

const OPEN_TIMEOUT = Duration.seconds(10);

const KEPT_STORE = {
  COLLECTIONS: "collections",
  WORDS: "words",
  SWITCHED_OFF: "switched-off collections",
} as const;

type KeptStore = (typeof KEPT_STORE)[keyof typeof KEPT_STORE];

const WORKER_CODES: ReadonlySet<unknown> = new Set([
  "PERSISTENCE_UNAVAILABLE",
  "INVALID_CONFIG",
  "INTERNAL",
]);

function workerCode(failure: Error): string | undefined {
  const code = "code" in failure ? failure.code : undefined;

  return WORKER_CODES.has(code) ? String(code) : undefined;
}

interface AccountsFolder {
  readonly keys: () => AsyncIterable<string>;
  readonly removeEntry: (name: string, options: { readonly recursive: boolean }) => Promise<void>;
}

interface CollectionsRoot {
  readonly getDirectoryHandle: (
    name: string,
    options: { readonly create: boolean },
  ) => Promise<AccountsFolder>;
}

export interface CollectionsDisk {
  readonly root: () => Promise<CollectionsRoot>;
  readonly open: (path: string) => Promise<KeptCollectionsDatabase>;
  readonly words?: (path: string) => Promise<KeptWordsDatabase>;
}

export type WhileUnheld = (accountId: string, remove: () => Promise<void>) => Promise<void>;

function databasePath(accountId: string, file = DATABASE_FILE): string {
  return `${ACCOUNTS_FOLDER}/${accountId}/${file}`;
}

function isGone(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "NotFoundError";
}

function unlessGone(cause: unknown): undefined {
  if (isGone(cause)) return undefined;
  throw cause;
}

export const OPFS_DISK: CollectionsDisk = {
  root: () => navigator.storage.getDirectory(),
  open: async (path) => {
    const opfs = await import("./web-kept-sqlite");
    const opening = opfs.opfsDatabase(path);
    warmStringCollation();

    return opfs.keptCollectionsIn(await opening);
  },
  words: async (path) => {
    const opfs = await import("./web-kept-sqlite");

    return opfs.keptWordsIn(await opfs.opfsDatabase(path));
  },
};

export async function forgetAccountFolders(
  disk: CollectionsDisk | undefined,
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
          code: failure instanceof Error ? workerCode(failure) : undefined,
        }),
        Option.none(),
      ),
    ),
  );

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

    const openWords = disk.words;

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

    return yield* keptCollectionsAt(
      { open: () => Promise.resolve(database), kept, heldRows: WEB_HELD_ROWS },
      path,
      accountId,
      keeps,
      {
        place: databasePath(accountId, WORDS_FILE),
        open: Option.isSome(words) ? () => Promise.resolve(words.value) : undefined,
      },
    );
  });
