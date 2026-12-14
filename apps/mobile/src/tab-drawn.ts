import {
  PRODUCT_SURFACE_EVENT,
  type ProductSurface,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import { useIsFocused } from "expo-router";
import { useLayoutEffect, useRef } from "react";
import { AppState } from "react-native";
import { useHostCount } from "./host/host-provider.js";
import { INSTALLED_BUILD_NUMBER } from "./installed-build.js";
import { lastTapAt } from "./taps.js";

const BUILD_NUMBER = INSTALLED_BUILD_NUMBER;

const TAP_WITHIN_MS = 3000;

const settledTabs = new Set<ProductSurface>();

interface Switching {
  readonly tapAt: number;
  readonly heardAt: number;
  startAt: number | undefined;
}

export function useTabDrawnCount(surface: ProductSurface, rowsShown: boolean): void {
  const count = useHostCount();
  const inFront = useIsFocused();
  const renderedAt = performance.now();
  const switching = useRef<Switching | undefined>(undefined);

  useLayoutEffect(() => {
    if (!inFront || settledTabs.has(surface)) return;
    settledTabs.add(surface);
    const tapAt = lastTapAt();

    if (tapAt === undefined || renderedAt - tapAt > TAP_WITHIN_MS) return;
    const timing: Switching = { tapAt, heardAt: renderedAt, startAt: undefined };
    switching.current = timing;
    requestAnimationFrame(() => {
      timing.startAt = performance.now();
    });
  }, [inFront, surface, renderedAt]);

  useLayoutEffect(() => {
    const timing = switching.current;

    if (timing === undefined || !rowsShown) return;
    switching.current = undefined;
    requestAnimationFrame(() => {
      if (AppState.currentState !== "active") return;
      const standAt = performance.now();

      count(PRODUCT_SURFACE_EVENT.TAB_DRAWN, {
        surface,
        busy_ms: productOpenMilliseconds(timing.heardAt - timing.tapAt),
        start_ms: productOpenMilliseconds((timing.startAt ?? standAt) - timing.tapAt),
        stand_ms: productOpenMilliseconds(standAt - timing.tapAt),
        ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
      });
    });
  }, [count, surface, rowsShown]);
}
