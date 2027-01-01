import {
  PRODUCT_TRANSITION_KIND,
  PRODUCT_TRANSITION_OUTCOME,
  type ProductEventPropertiesFor,
  type ProductTransitionKind,
  type ProductTransitionOutcome,
  productLagMilliseconds,
  productScreen,
} from "@repo/features/analytics";
import { AppState } from "react-native";
import { surfaceOfScreen } from "./shown-screen.js";

export const TRANSITION_CAP_MS = 10_000;

const INDEX_SEGMENT = /(^|\/)index$/u;

export type ScreenTransition = ProductEventPropertiesFor<"screen:transition">;

interface StackRoute {
  readonly key: string;
  readonly name: string;
}

export interface StackRoutes {
  readonly index: number;
  readonly routes: readonly StackRoute[];
}

interface Moving {
  readonly route: StackRoute;
  readonly kind: ProductTransitionKind;
  readonly startedAt: number;
  readonly cap: ReturnType<typeof setTimeout>;
  readonly removedByApp: boolean;
  uncoversPage: boolean;
  hiddenAt: number | undefined;
  told: boolean;
}

function placeOf(route: StackRoute): Pick<ScreenTransition, "screen" | "surface"> {
  const screen = productScreen(`/${route.name.replace(INDEX_SEGMENT, "")}`);

  if (screen === undefined) return {};
  const surface = surfaceOfScreen(screen);

  return { screen, ...(surface === undefined ? undefined : { surface }) };
}

export function transitionWatch(
  sheets: ReadonlySet<string>,
  count: (transition: ScreenTransition) => void,
) {
  const opened = new Set<string>();
  let moving: Moving | undefined;
  let top: StackRoute | undefined;
  let away = false;

  const tell = (ended: Moving, outcome: ProductTransitionOutcome, endedAt: number) => {
    clearTimeout(ended.cap);

    if (ended.told || (ended.kind === PRODUCT_TRANSITION_KIND.BACK && !ended.uncoversPage)) return;
    ended.told = true;
    count({
      transition_kind: ended.kind,
      transition_outcome: outcome,
      transition_ms: productLagMilliseconds(endedAt - ended.startedAt),
      ...placeOf(ended.route),
    });
  };

  const settle = (outcome: ProductTransitionOutcome, endedAt = performance.now()) => {
    if (moving !== undefined) tell(moving, outcome, endedAt);
    moving = undefined;
  };

  const drop = () => {
    if (moving !== undefined) clearTimeout(moving.cap);
    moving = undefined;
  };

  const begin = (route: StackRoute, kind: ProductTransitionKind, removedByApp = false) => {
    if (moving?.removedByApp) settle(PRODUCT_TRANSITION_OUTCOME.COMPLETED);
    else if (moving?.kind === PRODUCT_TRANSITION_KIND.SHEET_OPEN) {
      settle(PRODUCT_TRANSITION_OUTCOME.CANCELED);
    } else drop();

    if (away) return;

    const started: Moving = {
      route,
      kind,
      startedAt: performance.now(),
      cap: setTimeout(
        () => tell(started, PRODUCT_TRANSITION_OUTCOME.STALLED, performance.now()),
        TRANSITION_CAP_MS,
      ),
      removedByApp,
      uncoversPage: false,
      hiddenAt: undefined,
      told: false,
    };

    moving = started;
  };

  const opens = (route: StackRoute) => {
    if (sheets.has(route.name)) {
      if (opened.has(route.key)) return;
      opened.add(route.key);
      begin(route, PRODUCT_TRANSITION_KIND.SHEET_OPEN);
    } else if (moving !== undefined && moving.route.key !== route.key) {
      moving.uncoversPage = true;
    }
  };

  const isClosing = (key: string | undefined): boolean =>
    moving !== undefined &&
    moving.route.key === key &&
    moving.kind !== PRODUCT_TRANSITION_KIND.SHEET_OPEN;

  return {
    started: (key: string | undefined, closing: boolean, { index, routes }: StackRoutes) => {
      const route = routes.find((each) => each.key === key);

      if (route === undefined) return;

      if (!closing) opens(route);
      else if (index > 0 && routes[index] === route) {
        begin(
          route,
          sheets.has(route.name)
            ? PRODUCT_TRANSITION_KIND.SHEET_CLOSE
            : PRODUCT_TRANSITION_KIND.BACK,
        );
      }
    },
    ended: (key: string | undefined, closing: boolean) => {
      if (moving === undefined || moving.route.key !== key) return;

      if (!isClosing(key)) {
        if (!closing) settle(PRODUCT_TRANSITION_OUTCOME.COMPLETED);
      } else if (closing) {
        clearTimeout(moving.cap);
        moving.hiddenAt = performance.now();
      } else if (moving.hiddenAt === undefined) settle(PRODUCT_TRANSITION_OUTCOME.CANCELED);
      else drop();
    },
    gestureCanceled: (key: string | undefined) => {
      if (isClosing(key)) settle(PRODUCT_TRANSITION_OUTCOME.CANCELED);
    },
    routesChanged: ({ index, routes }: StackRoutes) => {
      const keys = new Set(routes.map((route) => route.key));
      const left = top;
      top = routes[index];

      for (const key of opened) if (!keys.has(key)) opened.delete(key);

      if (left === undefined || keys.has(left.key)) return;

      if (isClosing(left.key)) settle(PRODUCT_TRANSITION_OUTCOME.COMPLETED, moving?.hiddenAt);
      else if (sheets.has(left.name)) begin(left, PRODUCT_TRANSITION_KIND.SHEET_CLOSE, true);
    },
    stackSettled: () => {
      if (moving?.removedByApp) settle(PRODUCT_TRANSITION_OUTCOME.COMPLETED);
    },
    watch: (): (() => void) => {
      const change = AppState.addEventListener("change", (next) => {
        away = next === "background";

        if (!away || moving === undefined) return;
        clearTimeout(moving.cap);
        moving.told = true;
      });

      return () => {
        change.remove();
        drop();
      };
    },
  };
}
