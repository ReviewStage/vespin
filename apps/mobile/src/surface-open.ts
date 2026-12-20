import {
  PRODUCT_LAYOUT,
  PRODUCT_SURFACE,
  PRODUCT_SURFACE_EVENT,
  type ProductLayout,
  type ProductSurface,
} from "@repo/features/analytics";
import { IOS_TAB, type IosTab } from "@repo/features/ios-app-links";
import {
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  type WindowSizeClass,
  windowSizeClass,
} from "@repo/ui-native";
import { useEffect, useRef } from "react";
import { Dimensions } from "react-native";
import { useHostCount } from "./host/host-provider.js";

const LAYOUT_OF_SIZE_CLASS = {
  [WINDOW_SIZE_CLASS.REGULAR]: PRODUCT_LAYOUT.WIDE,
  [WINDOW_SIZE_CLASS.COMPACT]: PRODUCT_LAYOUT.NARROW,
} as const satisfies Record<WindowSizeClass, ProductLayout>;

const SURFACE_OF_TAB = {
  [IOS_TAB.AGENTS]: PRODUCT_SURFACE.HOME,
  [IOS_TAB.TASKS]: PRODUCT_SURFACE.TASKS,
  [IOS_TAB.AUTOMATIONS]: PRODUCT_SURFACE.AUTOMATIONS,
  [IOS_TAB.SEARCH]: PRODUCT_SURFACE.SEARCH,
} as const satisfies Record<IosTab, ProductSurface>;

const HAND_OFF_MS = 2000;

type HandedOpen = { readonly of: string | undefined; readonly at: number };

const handed = new Map<ProductSurface, readonly HandedOpen[]>();

const opened = new Set<ProductSurface>();

export function surfaceOpenedYet(surface: ProductSurface): boolean {
  return opened.has(surface);
}

function layoutNow(): ProductLayout {
  const { width, height } = Dimensions.get("window");

  return LAYOUT_OF_SIZE_CLASS[windowSizeClass(width, height)];
}

function takeHanded(surface: ProductSurface, of: string | undefined, now: number): boolean {
  const waiting = (handed.get(surface) ?? []).filter((open) => now - open.at < HAND_OFF_MS);
  const index = waiting.findIndex((open) => open.of === of);
  handed.set(
    surface,
    waiting.filter((_, at) => at !== index),
  );

  return index !== -1;
}

export function useSurfaceOpen(surface: ProductSurface | undefined, of?: string): void {
  const count = useHostCount();
  const layout = LAYOUT_OF_SIZE_CLASS[useWindowSizeClass()];
  const drawnIn = useRef(layout);
  useEffect(() => {
    drawnIn.current = layout;
  }, [layout]);
  useEffect(() => {
    if (surface === undefined) return;
    opened.add(surface);

    if (!takeHanded(surface, of, Date.now())) {
      count(PRODUCT_SURFACE_EVENT.SURFACE_OPEN, { surface, layout: layoutNow() });
    }

    return () => {
      if (drawnIn.current === layoutNow()) return;
      handed.set(surface, [...(handed.get(surface) ?? []), { of, at: Date.now() }]);
    };
  }, [count, surface, of]);
}

export function useTabSurfaceOpen(tab: IosTab | undefined): void {
  const count = useHostCount();
  const last = useRef<IosTab | undefined>(undefined);
  useEffect(() => {
    if (tab === undefined || tab === last.current) return;

    last.current = tab;
    count(PRODUCT_SURFACE_EVENT.SURFACE_OPEN, {
      surface: SURFACE_OF_TAB[tab],
      layout: layoutNow(),
    });
  }, [count, tab]);
}
