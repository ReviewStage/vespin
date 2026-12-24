import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { replicaStorageContract } from "@repo/sync/testing/replica-storage-contract";
import { Effect, Layer } from "effect";
import { DESKTOP_COLLECTIONS_BUDGET_BYTES, keptCollectionsOver } from "./kept-sqlite.js";
import { portedKeptStore } from "./kept-sqlite-remote.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { DEVICE_KEPT_KINDS } from "./sync-switches.js";
import { inProcessOver } from "./testing/in-process-kept-store.js";
import { localPlatform } from "./testing/local-store.js";
import { previousStoreLaid } from "./testing/previous-store.js";

const desktopDriver = Layer.effect(
  LocalDatabaseDriver,
  Effect.map(LocalDatabaseDriver, (driver) => ({
    ...driver,
    collections: {
      open: async (file: string) =>
        keptCollectionsOver(
          await portedKeptStore(
            inProcessOver((opened) => nodeSqlitePrimitives(opened)),
            file,
            DESKTOP_COLLECTIONS_BUDGET_BYTES,
          ),
        ),
      kept: DEVICE_KEPT_KINDS,
    },
  })),
).pipe(Layer.provideMerge(localPlatform));

replicaStorageContract(
  "the desktop's SQLite, its collections behind the utility process's port",
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();

    return {
      storage: yield* sqliteBackend(root),
      leftByPreviousBuild: (accountId: string) => previousStoreLaid(root, accountId),
    };
  }).pipe(Effect.provide(desktopDriver)),
);
