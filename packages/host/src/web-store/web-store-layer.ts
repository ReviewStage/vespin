import { Effect, Layer } from "effect";
import { DEVICE_KEPT_KINDS } from "../device-stored.js";
import { LocalStoreBackend } from "../local-copy.js";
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
  const locks = "locks" in navigator ? navigator.locks : undefined;

  const disk = usableOpfsDisk(
    "storage" in navigator ? navigator.storage : undefined,
    memory,
    (accountId) => storeFreeFor(locks, accountId),
  );

  return Layer.effect(
    LocalStoreBackend,
    Effect.map(
      Effect.promise(() => disk),
      (usable) =>
        webLocalStore({
          databases: indexedDB,
          keyRange: IDBKeyRange,
          locks,
          kept: DEVICE_KEPT_KINDS,
          disk: usable,
          accountDatabase: accountDatabaseChosen(memory),
        }),
    ),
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
