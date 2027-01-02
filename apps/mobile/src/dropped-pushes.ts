import {
  PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  type ProductSurface,
} from "@repo/features/analytics";
import type { HostCount } from "./host/host-provider.js";
import { surfaceOfScreen } from "./shown-screen.js";

const SAME_PRESS_MS = 1000;

const INDEX_SEGMENT = /(^|\/)index$/u;

const DROPPED_PUSH_CRUMB = {
  category: "navigation",
  level: "info",
  message: "Dropped a duplicate push",
} as const;

interface DroppedPush {
  readonly surface?: ProductSurface;
}

export type DroppedPushCrumb = typeof DROPPED_PUSH_CRUMB & { readonly data: DroppedPush };

interface DroppedPushTold {
  readonly count: HostCount;
  readonly keepCrumb: (crumb: DroppedPushCrumb) => void;
  readonly build:
    | Pick<
        ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.NAVIGATION_PUSH_DROPPED>,
        "app_build"
      >
    | undefined;
}

let told: DroppedPushTold | undefined;

let last: { readonly key: string; readonly at: number } | undefined;

function surfaceOfRoutes(routeNames: readonly string[]): ProductSurface | undefined {
  return routeNames
    .map((name) => surfaceOfScreen(`/${name.replace(INDEX_SEGMENT, "")}`))
    .findLast((surface) => surface !== undefined);
}

function tell(dropped: DroppedPush): void {
  told?.keepCrumb({ ...DROPPED_PUSH_CRUMB, data: dropped });
  told?.count(PRODUCT_SURFACE_EVENT.NAVIGATION_PUSH_DROPPED, { ...dropped, ...told.build });
}

export function noteDroppedPush(routeKey: string, routeNames: readonly string[]): void {
  const now = performance.now();

  if (last?.key === routeKey && now - last.at < SAME_PRESS_MS) return;
  last = { key: routeKey, at: now };
  const surface = surfaceOfRoutes(routeNames);

  queueMicrotask(() => tell(surface === undefined ? {} : { surface }));
}

export function countDroppedPushesWith(telling: DroppedPushTold): () => void {
  told = telling;

  return () => {
    if (told === telling) told = undefined;
  };
}
