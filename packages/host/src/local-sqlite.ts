import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { Context, Effect, Path, RcMap, type Scope } from "effect";
import * as FileSystem from "effect/FileSystem";
import { accountCollections, accountTablesOpened } from "./account-database.js";
import { openAccountFile } from "./account-files.js";
import { localHeldKept } from "./held-kept.js";
import { keepsInboxOf, type LocalStoreBackendSeam, type LocalStoreOpened } from "./local-copy.js";
import {
  followedAway,
  forgetLocalDatabase,
  keptBesideTables,
  LocalDatabaseDriver,
  type LocalDatabaseFailed,
  openKeptCollections,
  openLocalDatabase,
} from "./local-database.js";
import { localDrafts, localOutbox, localRefused } from "./local-queues.js";
import { localRows } from "./local-rows.js";
import { storageTelemetry } from "./storage-telemetry.js";

type BackendNeeds = LocalDatabaseDriver | FileSystem.FileSystem | Path.Path | Scope.Scope;

const CHOICE_UNREAD = "host.accountDatabase.choiceUnread";

export const sqliteBackend = Effect.fn("host/sqliteBackend")(function* (stateRoot: string) {
  const context = Context.pick(
    LocalDatabaseDriver,
    FileSystem.FileSystem,
    Path.Path,
  )(yield* Effect.context<LocalDatabaseDriver | FileSystem.FileSystem | Path.Path>());

  const { collections, account, away } = yield* LocalDatabaseDriver;

  const telemetry = yield* storageTelemetry;

  const keepsInbox = keepsInboxOf(collections?.kept);

  const accountChosen = yield* Effect.cached(
    Effect.tryPromise(() => account?.chosen() ?? Promise.resolve(false)).pipe(
      Effect.catch((failure) =>
        Effect.as(reportUnexpected(CHOICE_UNREAD, { cause: failureKind(failure) }), false),
      ),
    ),
  );

  const accountFiles =
    account === undefined
      ? undefined
      : yield* RcMap.make({
          lookup: (accountId: string) => openAccountFile(account, stateRoot, accountId),
        });

  const oneFileOpened = (files: NonNullable<typeof accountFiles>, accountId: string) =>
    Effect.map(RcMap.get(files, accountId), (opened) => ({
      ...opened,
      collections: Effect.flatMap(accountCollections(opened, collections, accountId), (kept) =>
        kept === undefined ? Effect.undefined : followedAway(kept, away),
      ),
    }));

  const localReplacedOpened = (files: NonNullable<typeof accountFiles>, accountId: string) =>
    Effect.map(
      RcMap.get(files, accountId),
      ({ rows, queues, held, tables: openTables, collectionsLeft, parking }) => ({
        rows,
        queues,
        held,
        collections: Effect.gen(function* () {
          const left = yield* Effect.promise(collectionsLeft);
          const tables = yield* accountTablesOpened(openTables, accountId, left);
          const kept = yield* openKeptCollections(stateRoot, accountId, parking);

          return kept === undefined || tables === undefined ? kept : keptBesideTables(kept, tables);
        }).pipe(Effect.provideContext(context)),
      }),
    );

  const separateFilesOpened = (accountId: string) =>
    Effect.map(openLocalDatabase(stateRoot, accountId), (connection) => ({
      rows: localRows(connection),
      queues: {
        outbox: localOutbox(connection),
        refused: localRefused(connection),
        drafts: localDrafts(connection),
      },
      held: localHeldKept(connection, telemetry),
      collections: openKeptCollections(stateRoot, accountId).pipe(Effect.provideContext(context)),
    }));

  return {
    keepsInbox,
    keepsOnDisk: Effect.succeed(true),
    open: (accountId) =>
      Effect.flatMap(
        accountChosen,
        (chosen): Effect.Effect<LocalStoreOpened, LocalDatabaseFailed, BackendNeeds> => {
          if (accountFiles !== undefined && chosen) return oneFileOpened(accountFiles, accountId);

          if (accountFiles !== undefined && account?.replacesLocal === true)
            return localReplacedOpened(accountFiles, accountId);

          return separateFilesOpened(accountId);
        },
      ).pipe(Effect.provideContext(context)),
    forget: (accountId) =>
      forgetLocalDatabase(stateRoot, accountId).pipe(Effect.provideContext(context)),
  } satisfies LocalStoreBackendSeam;
});
