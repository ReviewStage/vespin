import {
  PRODUCT_OPEN_ORDER,
  PRODUCT_SURFACE_EVENT,
  type ProductOpenOrder,
  type ProductSurface,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import { useNavigation } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";
import { anotherTabInFront } from "./standing-model.js";
import { useOwnTab } from "./tab-route.js";
import { tabVisits } from "./tab-visits.js";
import { lastTapAt } from "./taps.js";

const TAP_WITHIN_MS = 3000;

const visits = tabVisits();

interface Switching {
  readonly order: ProductOpenOrder;
  readonly tapAt: number;
  readonly heardAt: number;
  startAt: number | undefined;
}

export function useTabDrawnCount(surface: ProductSurface, rowsShown: boolean): void {
  const count = useHostCount();
  const navigation = useNavigation();
  const ownTab = useOwnTab();
  const [mountedAt] = useState(() => (navigation.isFocused() ? performance.now() : undefined));
  const switching = useRef<Switching | undefined>(undefined);
  const rowsShownRef = useRef(rowsShown);

  const flush = useCallback(() => {
    const timing = switching.current;

    if (timing === undefined || !rowsShownRef.current) return;
    switching.current = undefined;
    requestAnimationFrame(() => {
      if (AppState.currentState !== "active") return;
      const standAt = performance.now();

      count(PRODUCT_SURFACE_EVENT.TAB_DRAWN, {
        surface,
        busy_ms: productOpenMilliseconds(timing.heardAt - timing.tapAt),
        start_ms: productOpenMilliseconds((timing.startAt ?? standAt) - timing.tapAt),
        stand_ms: productOpenMilliseconds(standAt - timing.tapAt),
        open_order: timing.order,
        ...APP_BUILD,
      });
    });
  }, [count, surface]);

  useLayoutEffect(() => {
    rowsShownRef.current = rowsShown;
    flush();
  }, [rowsShown, flush]);

  useFocusEffect(
    useCallback(() => {
      const leave = () => {
        if (!anotherTabInFront(navigation.getParent(), ownTab)) return;
        visits.left(surface);
        switching.current = undefined;
      };

      const order = visits.arrived(surface);

      if (order === undefined) return leave;
      const tapAt = lastTapAt();
      const now = performance.now();
      const heardAt = order === PRODUCT_OPEN_ORDER.FIRST ? (mountedAt ?? now) : now;

      if (tapAt === undefined || heardAt - tapAt > TAP_WITHIN_MS) return leave;
      const timing: Switching = { order, tapAt, heardAt, startAt: undefined };
      switching.current = timing;
      requestAnimationFrame(() => {
        timing.startAt = performance.now();
      });
      flush();

      return leave;
    }, [surface, mountedAt, navigation, ownTab, flush]),
  );
}
