import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { replicaStorageContract } from "@repo/sync/testing/replica-storage-contract";
import { Effect, Layer } from "effect";
import { accountDatabaseOf } from "./account-store.js";
import { DEVICE_KEPT_KINDS } from "./device-stored.js";
import { DESKTOP_COLLECTIONS_BUDGET_BYTES, keptCollectionsOver } from "./kept-sqlite.js";
import { portedAccountStore, portedKeptStore } from "./kept-sqlite-remote.js";
import { LocalDatabaseDriver, type LocalDatabaseDriverSeam } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqlitePrimitives } from "./node/index.js";
import { inProcessOver } from "./testing/in-process-kept-store.js";
import { localPlatform } from "./testing/local-store.js";
import { previousStoreLaid } from "./testing/previous-store.js";

const spawned = inProcessOver((opened) => nodeSqlitePrimitives(opened));

const collections = {
  open: async (file: string) =>
    keptCollectionsOver(await portedKeptStore(spawned, file, DESKTOP_COLLECTIONS_BUDGET_BYTES)),
  kept: DEVICE_KEPT_KINDS,
};

const account = {
  chosen: () => Promise.resolve(true),
  open: async (file: string) =>
    accountDatabaseOf(await portedAccountStore(spawned, file, DESKTOP_COLLECTIONS_BUDGET_BYTES)),
};

const desktopDriver = (change: Partial<LocalDatabaseDriverSeam>) =>
  Layer.effect(
    LocalDatabaseDriver,
    Effect.map(LocalDatabaseDriver, (driver) => ({ ...driver, collections, ...change })),
  ).pipe(Layer.provideMerge(localPlatform));

const desktopContract = (name: string, change: Partial<LocalDatabaseDriverSeam>) =>
  replicaStorageContract(
    name,
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();

      return {
        storage: yield* sqliteBackend(root),
        leftByPreviousBuild: (accountId: string) => previousStoreLaid(root, accountId),
      };
    }).pipe(Effect.provide(desktopDriver(change))),
  );

desktopContract("the desktop's SQLite, its collections behind the utility process's port", {});

desktopContract("the desktop's one account database, all behind the utility process's port", {
  account,
  open: () => {
    throw new Error("the main process opened a database");
  },
});
