import { Effect, Layer } from "effect";
import { DEVICE_KEPT_KINDS } from "../device-stored.js";
import { keepsInboxOf, LocalStoreBackend } from "../local-copy.js";
import { storageTelemetry } from "../storage-telemetry.js";
import { FILES_KEY } from "./local-storage-file-system.js";
import {
  type AccountMemory,
  accountDatabaseChosen,
  forgetAccountFolders,
  KEPT_MEMORY_KEYS,
  type OpfsStorage,
  usableOpfsDisk,
} from "./web-kept-collections.js";
import { forgetTabStores, storeFreeFor, webLocalStore } from "./web-local-store.js";

export function webStoreLayer(
  memory: AccountMemory,
): Layer.Layer<LocalStoreBackend> | Layer.Layer<never> {
  if (typeof indexedDB === "undefined") return Layer.empty;

  return Layer.effect(
    LocalStoreBackend,
    Effect.map(storageTelemetry, (telemetry) => {
      const locks = "locks" in navigator ? navigator.locks : undefined;

      const disk = usableOpfsDisk(
        "storage" in navigator ? navigator.storage : undefined,
        memory,
        (accountId) => storeFreeFor(locks, accountId, telemetry),
      );

      const store = disk.then((usable) =>
        webLocalStore({
          databases: indexedDB,
          keyRange: IDBKeyRange,
          locks,
          kept: DEVICE_KEPT_KINDS,
          disk: usable,
          accountDatabase: accountDatabaseChosen(memory),
        }),
      );

      const probed = Effect.promise(() => store);

      return {
        keepsInbox: keepsInboxOf(DEVICE_KEPT_KINDS),
        keepsOnDisk: Effect.flatMap(probed, ({ keepsOnDisk }) => keepsOnDisk),
        open: (accountId) => Effect.flatMap(probed, ({ open }) => open(accountId)),
        forget: (accountId) => Effect.flatMap(probed, ({ forget }) => forget(accountId)),
      };
    }),
  );
}

export async function forgetWebStores(
  memory: AccountMemory,
  databases: IDBFactory = indexedDB,
  storage: OpfsStorage = navigator.storage,
): Promise<void> {
  for (const key of [FILES_KEY, ...KEPT_MEMORY_KEYS]) memory.removeItem(key);

  await Promise.all([
    forgetTabStores(databases),
    forgetAccountFolders(
      { root: () => storage.getDirectory() },
      () => true,
      (_, remove) => remove(),
    ),
  ]);
}
