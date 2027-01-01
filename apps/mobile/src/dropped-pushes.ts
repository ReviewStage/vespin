import {
  PRODUCT_SURFACE,
  PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  type ProductSurface,
} from "@repo/features/analytics";
import type { HostCount } from "./host/host-provider.js";

const SAME_PRESS_MS = 1000;

const SURFACE_OF_ROUTE: ReadonlyMap<string, ProductSurface> = new Map([
  ["agents/index", PRODUCT_SURFACE.HOME],
  ["agents/[id]/index", PRODUCT_SURFACE.AGENT],
  ["agents/[id]/transcript", PRODUCT_SURFACE.AGENT],
  ["agents/[id]/worker/[call]", PRODUCT_SURFACE.SUBAGENT],
  ["agents/[id]/thread/[root]", PRODUCT_SURFACE.THREAD],
  ["agents/[id]/inbox", PRODUCT_SURFACE.INBOX],
  ["agents/[id]/page", PRODUCT_SURFACE.PAGE],
  ["agents/[id]/pull/[number]", PRODUCT_SURFACE.PULL_REQUEST],
  ["inbox/[id]", PRODUCT_SURFACE.THREAD],
  ["inbox/catch-up", PRODUCT_SURFACE.INBOX],
  ["tasks/index", PRODUCT_SURFACE.TASKS],
  ["tasks/[id]", PRODUCT_SURFACE.TASK],
  ["tasks/page/[id]", PRODUCT_SURFACE.PAGE],
  ["tasks/person/[id]", PRODUCT_SURFACE.PERSON],
  ["tasks/history/[id]", PRODUCT_SURFACE.VERSION_HISTORY],
  ["tasks/version/[id]", PRODUCT_SURFACE.VERSION_HISTORY],
  ["tasks/pull/[workspace]/[owner]/[name]/[number]/index", PRODUCT_SURFACE.PULL_REQUEST],
  ["automations/index", PRODUCT_SURFACE.AUTOMATIONS],
  ["automations/[id]/index", PRODUCT_SURFACE.AUTOMATIONS],
  ["automations/[id]/runs", PRODUCT_SURFACE.AUTOMATIONS],
  ["search/index", PRODUCT_SURFACE.SEARCH],
  ["settings", PRODUCT_SURFACE.SETTINGS],
]);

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

function surfaceOf(routeNames: readonly string[]): ProductSurface | undefined {
  const known = routeNames.findLast((name) => SURFACE_OF_ROUTE.has(name));

  return known === undefined ? undefined : SURFACE_OF_ROUTE.get(known);
}

function tell(dropped: DroppedPush): void {
  told?.keepCrumb({ ...DROPPED_PUSH_CRUMB, data: dropped });
  told?.count(PRODUCT_SURFACE_EVENT.NAVIGATION_PUSH_DROPPED, { ...dropped, ...told.build });
}

export function noteDroppedPush(routeKey: string, routeNames: readonly string[]): void {
  const now = performance.now();

  if (last?.key === routeKey && now - last.at < SAME_PRESS_MS) return;
  last = { key: routeKey, at: now };
  const surface = surfaceOf(routeNames);

  queueMicrotask(() => tell(surface === undefined ? {} : { surface }));
}

export function countDroppedPushesWith(telling: DroppedPushTold): () => void {
  told = telling;

  return () => {
    if (told === telling) told = undefined;
  };
}
