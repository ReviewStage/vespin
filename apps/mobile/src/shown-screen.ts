import {
  PRODUCT_SURFACE,
  type ProductEventPropertiesFor,
  type ProductSurface,
  productScreen,
} from "@repo/features/analytics";

const SCREENS_KEPT = 16;

const PULL_REQUEST_SCREEN = "/tasks/pull/[workspace]/[owner]/[name]/[number]";

const FIRST_SURFACE_UNDER: readonly (readonly [string, ProductSurface])[] = [
  ["/agents/[id]/thread", PRODUCT_SURFACE.THREAD],
  ["/agents/[id]/inbox", PRODUCT_SURFACE.INBOX],
  ["/agents/[id]/worker", PRODUCT_SURFACE.SUBAGENT],
  ["/agents/[id]/pull", PRODUCT_SURFACE.PULL_REQUEST],
  ["/agents/[id]/page", PRODUCT_SURFACE.PAGE],
  ["/agents/[id]", PRODUCT_SURFACE.AGENT],
  ["/agents", PRODUCT_SURFACE.HOME],
  ["/inbox/[id]", PRODUCT_SURFACE.THREAD],
  ["/inbox", PRODUCT_SURFACE.INBOX],
  ["/automations", PRODUCT_SURFACE.AUTOMATIONS],
  ["/search", PRODUCT_SURFACE.SEARCH],
  [`${PULL_REQUEST_SCREEN}/file`, PRODUCT_SURFACE.FILES],
  [`${PULL_REQUEST_SCREEN}/files`, PRODUCT_SURFACE.FILES],
  [PULL_REQUEST_SCREEN, PRODUCT_SURFACE.PULL_REQUEST],
  ["/tasks/person", PRODUCT_SURFACE.PERSON],
  ["/tasks/page", PRODUCT_SURFACE.PAGE],
  ["/tasks/version", PRODUCT_SURFACE.VERSION_HISTORY],
  ["/tasks/history", PRODUCT_SURFACE.VERSION_HISTORY],
  ["/tasks/[id]", PRODUCT_SURFACE.TASK],
  ["/task-comment", PRODUCT_SURFACE.COMMENTS],
  ["/settings", PRODUCT_SURFACE.SETTINGS],
];

const TASKS_SCREEN = "/tasks";

interface ShownScreen {
  readonly screen: string;
  readonly at: number;
}

const shown: ShownScreen[] = [];

export function noteScreen(screen: string, at: number): void {
  shown.push({ screen, at });

  if (shown.length > SCREENS_KEPT) shown.shift();
}

export function surfaceOfScreen(screen: string): ProductSurface | undefined {
  if (screen === TASKS_SCREEN) return PRODUCT_SURFACE.TASKS;

  return FIRST_SURFACE_UNDER.find(([top]) => screen === top || screen.startsWith(`${top}/`))?.[1];
}

export function placeShownAt(
  at: number,
): Pick<ProductEventPropertiesFor<"tap:lag">, "screen" | "surface"> {
  const last = shown.findLast((each) => each.at <= at);
  const screen = last && productScreen(last.screen);

  if (screen === undefined) return {};
  const surface = surfaceOfScreen(screen);

  return { screen, ...(surface === undefined ? undefined : { surface }) };
}
