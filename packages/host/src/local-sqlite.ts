import { Context, Effect, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { localHeldKept } from "./held-kept.js";
import { INBOX_THREAD } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import type { LocalStoreBackendSeam } from "./local-copy.js";
import {
  forgetLocalDatabase,
  keepsKind,
  LocalDatabaseDriver,
  openKeptCollections,
  openLocalDatabase,
} from "./local-database.js";
import { localOutbox, localRefused } from "./local-queues.js";
import { localRows } from "./local-rows.js";

const INBOX_KINDS = [INBOX_THREAD, INBOX_MESSAGE];

export const sqliteBackend = Effect.fn("host/sqliteBackend")(function* (stateRoot: string) {
  const context = Context.pick(
    LocalDatabaseDriver,
    FileSystem.FileSystem,
    Path.Path,
  )(yield* Effect.context<LocalDatabaseDriver | FileSystem.FileSystem | Path.Path>());

  const { collections } = yield* LocalDatabaseDriver;

  const keepsInbox =
    collections !== undefined &&
    INBOX_KINDS.every(
      (kind) => kind.stored !== undefined && keepsKind(collections.kept, kind.stored),
    );

  return {
    keepsInbox,
    open: (accountId, keeps) =>
      Effect.map(openLocalDatabase(stateRoot, accountId), (connection) => ({
        rows: localRows(connection),
        queues: { outbox: localOutbox(connection), refused: localRefused(connection) },
        held: localHeldKept(connection),
        collections: openKeptCollections(stateRoot, accountId, keeps).pipe(
          Effect.provideContext(context),
        ),
      })).pipe(Effect.provideContext(context)),
    forget: (accountId) =>
      forgetLocalDatabase(stateRoot, accountId).pipe(Effect.provideContext(context)),
  } satisfies LocalStoreBackendSeam;
});
