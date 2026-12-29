import { PRODUCT_NAME } from "@repo/features/product-name";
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
import { startedEarly } from "@repo/host/process-asking";
import { Context, Effect, Layer } from "effect";
import type { DesktopConfig } from "./desktop-config";
import { utilityProcessSpawn } from "./utility-process-spawn";

const ENTRY = "kept-collections.js";

const SERVICE_NAME = `${PRODUCT_NAME} Kept Collections`;

export class KeptStoreProcess extends Context.Service<KeptStoreProcess, SpawnKeptStoreProcess>()(
  "@repo/desktop/KeptStoreProcess",
) {}

export const keptStoreProcessLayer = ({
  resourceDirectory,
  runMode,
}: Pick<DesktopConfig, "resourceDirectory" | "runMode">): Layer.Layer<KeptStoreProcess> => {
  const spawn: SpawnKeptStoreProcess = utilityProcessSpawn(resourceDirectory, ENTRY, SERVICE_NAME);

  return Layer.effect(
    KeptStoreProcess,
    runMode.requiresAccount ? startedEarly(spawn) : Effect.succeed(spawn),
  );
};

export function keptCollectionsInUtilityProcess(
  spawn: SpawnKeptStoreProcess,
): KeptCollectionsDriver {
  return {
    open: async (file) =>
      keptCollectionsOver(await portedKeptStore(spawn, file, DESKTOP_COLLECTIONS_BUDGET_BYTES)),
    kept: DEVICE_KEPT_KINDS,
    heldRows: DESKTOP_HELD_ROWS,
  };
}

export function accountDatabaseInUtilityProcess(
  spawn: SpawnKeptStoreProcess,
  chosen: () => Promise<boolean>,
): AccountDatabaseDriver {
  return {
    chosen,
    open: async (file) =>
      accountDatabaseOf(await portedAccountStore(spawn, file, DESKTOP_COLLECTIONS_BUDGET_BYTES)),
  };
}
