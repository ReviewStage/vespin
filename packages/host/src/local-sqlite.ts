import { Context, Effect, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { localHeldKept } from "./held-kept.js";
import { keepsInboxOf, type LocalStoreBackendSeam } from "./local-copy.js";
import {
  forgetLocalDatabase,
  LocalDatabaseDriver,
  openKeptCollections,
  openLocalDatabase,
} from "./local-database.js";
import { localDrafts, localOutbox, localRefused } from "./local-queues.js";
import { localRows } from "./local-rows.js";

export const sqliteBackend = Effect.fn("host/sqliteBackend")(function* (stateRoot: string) {
  const context = Context.pick(
    LocalDatabaseDriver,
    FileSystem.FileSystem,
    Path.Path,
  )(yield* Effect.context<LocalDatabaseDriver | FileSystem.FileSystem | Path.Path>());

  const { collections } = yield* LocalDatabaseDriver;

  const keepsInbox = keepsInboxOf(collections?.kept);

  return {
    keepsInbox,
    open: (accountId, keeps) =>
      Effect.map(openLocalDatabase(stateRoot, accountId), (connection) => ({
        rows: localRows(connection),
        queues: {
          outbox: localOutbox(connection),
          refused: localRefused(connection),
          drafts: localDrafts(connection),
        },
        held: localHeldKept(connection),
        collections: openKeptCollections(stateRoot, accountId, keeps).pipe(
          Effect.provideContext(context),
        ),
      })).pipe(Effect.provideContext(context)),
    forget: (accountId) =>
      forgetLocalDatabase(stateRoot, accountId).pipe(Effect.provideContext(context)),
  } satisfies LocalStoreBackendSeam;
});
