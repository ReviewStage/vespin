import {
  PRODUCT_FILE_PROTECTION,
  PRODUCT_PROTECTED_DATA,
  PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  type ProductFileProtection,
  type ProductKeptOpened,
  type ProductLaunchedIn,
} from "@repo/features/analytics";
import type { HostCount } from "./host/host-provider.js";

type KeptOpen = ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.KEPT_OPEN>;

interface KeptOpenDevice {
  readonly launchedIn: ProductLaunchedIn;
  readonly protectedDataAvailable: () => Promise<boolean>;
  readonly protectionOf: (file: string) => string;
}

const IOS_FILE_PROTECTION: ReadonlyMap<string, ProductFileProtection> = new Map([
  [
    "NSFileProtectionCompleteUntilFirstUserAuthentication",
    PRODUCT_FILE_PROTECTION.UNTIL_FIRST_UNLOCK,
  ],
  ["NSFileProtectionComplete", PRODUCT_FILE_PROTECTION.COMPLETE],
  ["NSFileProtectionCompleteUnlessOpen", PRODUCT_FILE_PROTECTION.COMPLETE_UNLESS_OPEN],
]);

let noted = false;

let waiting: KeptOpen | undefined;

let hostCount: HostCount | undefined;

function handToHost(): void {
  if (hostCount === undefined || waiting === undefined) return;
  hostCount(PRODUCT_SURFACE_EVENT.KEPT_OPEN, waiting);
  waiting = undefined;
}

export function keptOpenBegunOn(
  device: KeptOpenDevice,
): (file: string) => (opened: ProductKeptOpened) => void {
  return (file) => {
    if (noted) return () => undefined;
    noted = true;
    const available = device.protectedDataAvailable();

    return (opened) => {
      available.then(
        (isAvailable) => {
          waiting = {
            file_protection:
              IOS_FILE_PROTECTION.get(device.protectionOf(file)) ?? PRODUCT_FILE_PROTECTION.NONE,
            protected_data: isAvailable
              ? PRODUCT_PROTECTED_DATA.AVAILABLE
              : PRODUCT_PROTECTED_DATA.UNAVAILABLE,
            kept_opened: opened,
            launched_in: device.launchedIn,
          };
          handToHost();
        },
        () => undefined,
      );
    };
  };
}

export function countKeptOpenWith(count: HostCount): void {
  hostCount = count;
  handToHost();
}
