import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { Context, Effect, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { accountCollections } from "./account-database.js";
import { openAccountFile } from "./account-files.js";
import { localHeldKept } from "./held-kept.js";
import { keepsInboxOf, type LocalStoreBackendSeam } from "./local-copy.js";
import {
  type AccountDatabaseDriver,
  followedAway,
  forgetLocalDatabase,
  LocalDatabaseDriver,
  openKeptCollections,
  openLocalDatabase,
} from "./local-database.js";
import { localDrafts, localOutbox, localRefused } from "./local-queues.js";
import { localRows } from "./local-rows.js";

const CHOICE_UNREAD = "host.accountDatabase.choiceUnread";

export const sqliteBackend = Effect.fn("host/sqliteBackend")(function* (stateRoot: string) {
  const context = Context.pick(
    LocalDatabaseDriver,
    FileSystem.FileSystem,
    Path.Path,
  )(yield* Effect.context<LocalDatabaseDriver | FileSystem.FileSystem | Path.Path>());

  const { collections, account, away } = yield* LocalDatabaseDriver;

  const keepsInbox = keepsInboxOf(collections?.kept);

  const accountChosen = yield* Effect.cached(
    Effect.tryPromise(() => account?.chosen() ?? Promise.resolve(false)).pipe(
      Effect.catch((failure) =>
        Effect.as(reportUnexpected(CHOICE_UNREAD, { cause: failureKind(failure) }), false),
      ),
    ),
  );

  const oneFileOpened = (driver: AccountDatabaseDriver, accountId: string) =>
    Effect.map(openAccountFile(driver, stateRoot, accountId), (opened) => ({
      ...opened,
      collections: Effect.flatMap(accountCollections(opened, collections, accountId), (kept) =>
        kept === undefined ? Effect.undefined : followedAway(kept, away),
      ),
    }));

  const separateFilesOpened = (accountId: string) =>
    Effect.map(openLocalDatabase(stateRoot, accountId), (connection) => ({
      rows: localRows(connection),
      queues: {
        outbox: localOutbox(connection),
        refused: localRefused(connection),
        drafts: localDrafts(connection),
      },
      held: localHeldKept(connection),
      collections: openKeptCollections(stateRoot, accountId).pipe(Effect.provideContext(context)),
    }));

  return {
    keepsInbox,
    keepsOnDisk: Effect.succeed(true),
    open: (accountId) =>
      Effect.flatMap(accountChosen, (chosen) =>
        account !== undefined && chosen
          ? oneFileOpened(account, accountId)
          : separateFilesOpened(accountId),
      ).pipe(Effect.provideContext(context)),
    forget: (accountId) =>
      forgetLocalDatabase(stateRoot, accountId).pipe(Effect.provideContext(context)),
  } satisfies LocalStoreBackendSeam;
});
