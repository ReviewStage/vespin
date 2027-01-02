import {
  PRODUCT_EVENT,
  type ProductEvent,
  type ProductEventPropertiesFor,
  productSessionCountBucket,
} from "@repo/features/analytics";
import type { NetworkContext } from "./network-context.js";

type OfflineRefused = ProductEventPropertiesFor<typeof PRODUCT_EVENT.WRITE_OFFLINE_REFUSED>;

interface OfflineRefusedSeams {
  readonly capture: (event: ProductEvent) => void;
  readonly network: () => NetworkContext;
  readonly place: () => Pick<OfflineRefused, "screen" | "surface">;
  readonly build: Pick<OfflineRefused, "app_build"> | undefined;
}

export function offlineRefusedCounts({
  capture,
  network,
  place,
  build,
}: OfflineRefusedSeams): (standing: number) => void {
  let counted = 0;

  return (standing) => {
    const fresh = standing - counted;
    counted = standing;

    if (fresh <= 0) return;
    const { network_type, internet_reachable } = network();

    capture({
      name: PRODUCT_EVENT.WRITE_OFFLINE_REFUSED,
      at: Date.now(),
      properties: {
        refused_writes: productSessionCountBucket(fresh),
        ...(network_type === null ? undefined : { network_type }),
        ...(internet_reachable === null ? undefined : { internet_reachable }),
        ...place(),
        ...build,
      },
    });
  };
}
