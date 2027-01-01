import {
  type PRODUCT_EVENT,
  type ProductEventPropertiesFor,
  productKeptMegabytes,
  productLagMilliseconds,
  productSessionCountBucket,
  productSidecarKilobytes,
} from "@repo/features/analytics";
import type { KeptStoreSize } from "./local-database.js";

export function keptSizeProperties(
  { fileBytes, evictedKinds, files }: KeptStoreSize,
  appBuild: string | undefined,
): ProductEventPropertiesFor<typeof PRODUCT_EVENT.KEPT_SIZE> {
  return {
    kept_mb: productKeptMegabytes(fileBytes),
    evicted_kinds: productSessionCountBucket(evictedKinds),
    ...(files === undefined
      ? undefined
      : {
          database_mb: productKeptMegabytes(files.databaseBytes),
          wal_kb: productSidecarKilobytes(files.walBytes),
          shm_kb: productSidecarKilobytes(files.shmBytes),
          checkpoint_ms: productLagMilliseconds(files.checkpoint.milliseconds),
          checkpoint_outcome: files.checkpoint.outcome,
        }),
    ...(appBuild === undefined ? undefined : { app_build: appBuild }),
  };
}
