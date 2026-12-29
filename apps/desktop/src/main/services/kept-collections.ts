import { PRODUCT_NAME } from "@repo/features/product-name";
import { accountDatabaseOf } from "@repo/host/account-store";
import { DEVICE_KEPT_KINDS } from "@repo/host/device-stored";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  DESKTOP_HELD_ROWS,
  keptCollectionsOver,
} from "@repo/host/kept-sqlite";
import { portedAccountStore, portedKeptStore } from "@repo/host/kept-sqlite-remote";
import type { AccountDatabaseDriver, KeptCollectionsDriver } from "@repo/host/local-database";
import { utilityProcessSpawn } from "./utility-process-spawn";

const ENTRY = "kept-collections.js";

const SERVICE_NAME = `${PRODUCT_NAME} Kept Collections`;

export function keptCollectionsInUtilityProcess(resourceDirectory: string): KeptCollectionsDriver {
  return {
    open: async (file) =>
      keptCollectionsOver(
        await portedKeptStore(
          utilityProcessSpawn(resourceDirectory, ENTRY, SERVICE_NAME),
          file,
          DESKTOP_COLLECTIONS_BUDGET_BYTES,
        ),
      ),
    kept: DEVICE_KEPT_KINDS,
    heldRows: DESKTOP_HELD_ROWS,
  };
}

export function accountDatabaseInUtilityProcess(
  resourceDirectory: string,
  chosen: () => Promise<boolean>,
): AccountDatabaseDriver {
  return {
    chosen,
    open: async (file) =>
      accountDatabaseOf(
        await portedAccountStore(
          utilityProcessSpawn(resourceDirectory, ENTRY, SERVICE_NAME),
          file,
          DESKTOP_COLLECTIONS_BUDGET_BYTES,
        ),
      ),
  };
}
