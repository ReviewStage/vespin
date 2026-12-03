import {
  PRODUCT_OPEN_ORDER,
  PRODUCT_PAGE_VERSION,
  PRODUCT_SURFACE_EVENT,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import Constants from "expo-constants";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useHostCount } from "./host/host-provider.js";

const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

let pageShownBefore = false;

export function usePageShownCount(versionNamed: boolean, read: boolean): () => void {
  const count = useHostCount();
  const [renderedAt] = useState(() => performance.now());
  const readAt = useRef<number | undefined>(undefined);
  const counted = useRef(false);

  useEffect(() => {
    if (read) readAt.current ??= performance.now();
  }, [read]);

  return useCallback(() => {
    if (counted.current || readAt.current === undefined) return;
    counted.current = true;

    if (AppState.currentState !== "active") return;
    const order = pageShownBefore ? PRODUCT_OPEN_ORDER.LATER : PRODUCT_OPEN_ORDER.FIRST;
    pageShownBefore = true;

    count(PRODUCT_SURFACE_EVENT.PAGE_SHOWN, {
      read_ms: productOpenMilliseconds(readAt.current - renderedAt),
      shown_ms: productOpenMilliseconds(performance.now() - renderedAt),
      page_version: versionNamed ? PRODUCT_PAGE_VERSION.NAMED : PRODUCT_PAGE_VERSION.NEWEST,
      open_order: order,
      ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
    });
  }, [count, renderedAt, versionNamed]);
}
