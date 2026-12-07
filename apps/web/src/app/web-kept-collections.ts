import {
  type KeepsKind,
  type KeptCollections,
  type KeptCollectionsDatabase,
  type KeptKinds,
  keepsNoKind,
  keptCollectionsAt,
  type LocalDatabaseFailed,
} from "@repo/host/local-database";
import { Duration, Effect, Option, type Scope } from "effect";

export const WEB_COLLECTIONS_BUDGET_BYTES = 256 * 1024 * 1024;

const ACCOUNTS_FOLDER = "vespin-collections";

const DATABASE_FILE = "collections.sqlite";

const OPEN_TIMEOUT = Duration.seconds(10);

export interface AccountsFolder {
  readonly keys: () => AsyncIterable<string>;
  readonly removeEntry: (name: string, options: { readonly recursive: boolean }) => Promise<void>;
}

export interface CollectionsRoot {
  readonly getDirectoryHandle: (
    name: string,
    options: { readonly create: boolean },
  ) => Promise<AccountsFolder>;
}

export interface CollectionsDisk {
  readonly root: () => Promise<CollectionsRoot>;
  readonly open: (path: string) => Promise<KeptCollectionsDatabase>;
}

export const OPFS_DISK: CollectionsDisk = {
  root: () => navigator.storage.getDirectory(),
  open: async (path) => {
    const opfs = await import("./web-kept-sqlite");

    return opfs.keptCollectionsIn(await opfs.opfsDatabase(path), WEB_COLLECTIONS_BUDGET_BYTES);
  },
};

function databasePath(accountId: string): string {
  return `${ACCOUNTS_FOLDER}/${accountId}/${DATABASE_FILE}`;
}

export async function forgetAccountFolders(
  disk: CollectionsDisk | undefined,
  forgotten: (accountId: string) => boolean,
): Promise<void> {
  if (disk === undefined) return;

  const folder = await (await disk.root())
    .getDirectoryHandle(ACCOUNTS_FOLDER, { create: false })
    .catch(() => undefined);

  if (folder === undefined) return;
  const accounts: string[] = [];

  for await (const accountId of folder.keys()) if (forgotten(accountId)) accounts.push(accountId);

  await Promise.all(
    accounts.map((accountId) =>
      folder.removeEntry(accountId, { recursive: true }).catch(() => undefined),
    ),
  );
}

export const webKeptCollections = (
  disk: CollectionsDisk | undefined,
  kept: KeptKinds,
  keeps: KeepsKind,
  accountId: string,
): Effect.Effect<KeptCollections | undefined, LocalDatabaseFailed, Scope.Scope> =>
  Effect.gen(function* () {
    if (disk === undefined || keepsNoKind(kept, keeps)) return undefined;
    const path = databasePath(accountId);

    const opening = yield* Effect.option(
      Effect.tryPromise(async (signal) => {
        const database = await disk.open(path);

        if (signal.aborted) {
          await database.close();
          throw signal.reason;
        }

        return database;
      }).pipe(Effect.timeout(OPEN_TIMEOUT)),
    );

    if (Option.isNone(opening)) {
      yield* Effect.logWarning(
        "the kept collections' store did not open, so stored kinds stay in memory",
      );

      return undefined;
    }

    const database = opening.value;

    return yield* keptCollectionsAt(
      { open: () => Promise.resolve(database), kept },
      path,
      accountId,
    );
  });
