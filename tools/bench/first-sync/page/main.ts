import { Effect, Layer, Path } from "effect";
import { PRODUCT_PLATFORM } from "../../../../packages/features/src/analytics/index.js";
import { LocalStoreBackend } from "../../../../packages/host/src/local-copy.js";
import { DEVICE_KEPT_KINDS } from "../../../../packages/host/src/sync-switches.js";
import { localStorageFileSystem } from "../../../../packages/host/src/web-store/local-storage-file-system.js";
import { opfsDisk } from "../../../../packages/host/src/web-store/web-kept-collections.js";
import {
  storeFreeFor,
  webLocalStore,
} from "../../../../packages/host/src/web-store/web-local-store.js";
import type { AccountSize, Replica } from "../account.js";
import { firstSync } from "../client.js";

const store = webLocalStore({
  databases: indexedDB,
  keyRange: IDBKeyRange,
  locks: navigator.locks,
  kept: DEVICE_KEPT_KINDS,
  disk: opfsDisk(localStorage, (accountId) => storeFreeFor(navigator.locks, accountId)),
});

const tab = Layer.mergeAll(
  localStorageFileSystem(localStorage),
  Path.layer,
  Layer.succeed(LocalStoreBackend, store),
);

const synced = (size: AccountSize, replica: Replica) =>
  Effect.runPromise(
    firstSync({
      origin: location.origin,
      stateRoot: "/app",
      platform: PRODUCT_PLATFORM.WEB,
      replica,
      size,
    }).pipe(Effect.provide(tab)),
  );

Object.assign(window, { firstSync: synced });
