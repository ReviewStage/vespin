import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  DESKTOP_HELD_ROWS,
  keptCollectionsOver,
} from "@repo/host/kept-sqlite";
import { portedKeptStore } from "@repo/host/kept-sqlite-remote";
import type { KeptCollectionsDriver } from "@repo/host/local-database";
import { DEVICE_KEPT_KINDS } from "@repo/host/sync-switches";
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
