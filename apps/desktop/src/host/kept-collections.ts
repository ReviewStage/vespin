import { accountDatabaseOf } from "@repo/host/account-store";
import { DEVICE_KEPT_KINDS } from "@repo/host/device-stored";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  DESKTOP_HELD_ROWS,
  keptCollectionsOver,
} from "@repo/host/kept-sqlite";
import {
  portedAccountStore,
  portedKeptStore,
  type SpawnKeptStoreProcess,
} from "@repo/host/kept-sqlite-remote";
import type { AccountDatabaseDriver, KeptCollectionsDriver } from "@repo/host/local-database";

export function keptCollectionsOverProcess(spawn: SpawnKeptStoreProcess): KeptCollectionsDriver {
  return {
    open: async (file) =>
      keptCollectionsOver(await portedKeptStore(spawn, file, DESKTOP_COLLECTIONS_BUDGET_BYTES)),
    kept: DEVICE_KEPT_KINDS,
    heldRows: DESKTOP_HELD_ROWS,
  };
}

export function accountDatabaseOverProcess(
  spawn: SpawnKeptStoreProcess,
  chosen: boolean,
): AccountDatabaseDriver {
  return {
    chosen: () => Promise.resolve(chosen),
    open: async (file) =>
      accountDatabaseOf(await portedAccountStore(spawn, file, DESKTOP_COLLECTIONS_BUDGET_BYTES)),
  };
}
