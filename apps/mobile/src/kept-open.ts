import {
  PRODUCT_FILE_PROTECTION,
  PRODUCT_PROTECTED_DATA,
  PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  type ProductFileProtection,
  type ProductKeptOpened,
} from "@repo/features/analytics";
import { useEffect } from "react";
import { protectedDataAvailable, protectionOf } from "./file-protection-module.js";
import { type HostCount, useHostCount } from "./host/host-provider.js";
import { launchBeganAway } from "./launch-state.js";

type KeptOpen = ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.KEPT_OPEN>;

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

export function keptOpenBegun(file: string): (opened: ProductKeptOpened) => void {
  if (noted || !launchBeganAway()) return () => undefined;
  noted = true;
  const available = protectedDataAvailable();

  return (opened) => {
    available.then(
      (isAvailable) => {
        waiting = {
          file_protection:
            IOS_FILE_PROTECTION.get(protectionOf(file)) ?? PRODUCT_FILE_PROTECTION.NONE,
          protected_data: isAvailable
            ? PRODUCT_PROTECTED_DATA.AVAILABLE
            : PRODUCT_PROTECTED_DATA.UNAVAILABLE,
          kept_opened: opened,
        };
        handToHost();
      },
      () => undefined,
    );
  };
}

export function useKeptOpenCount(): void {
  const count = useHostCount();

  useEffect(() => {
    hostCount = count;
    handToHost();
  }, [count]);
}
