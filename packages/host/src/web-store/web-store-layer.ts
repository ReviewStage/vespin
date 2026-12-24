import { Effect, Layer } from "effect";
import { LocalStoreBackend } from "../local-copy.js";
import { DEVICE_KEPT_KINDS } from "../sync-switches.js";
import { type AccountMemory, usableOpfsDisk } from "./web-kept-collections.js";
import { storeFreeFor, webLocalStore } from "./web-local-store.js";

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
        }),
    ),
  );
}
