import { createElement, type ReactNode, type Ref, useSyncExternalStore } from "react";
import type { ScaledSize } from "react-native";

const SCREEN_SCALE = 3;

export const PixelRatio = {
  getPixelSizeForLayoutSize: (size: number): number => Math.round(size * SCREEN_SCALE),
  roundToNearestPixel: (size: number): number => Math.round(size * SCREEN_SCALE) / SCREEN_SCALE,
};

let shownWindow: ScaledSize = {
  width: 0,
  height: 0,
  scale: SCREEN_SCALE,
  fontScale: 1,
};

const windowListeners = new Set<() => void>();

export const Dimensions = {
  get: (): ScaledSize => shownWindow,
  set: ({ window }: { readonly window: ScaledSize }): void => {
    shownWindow = window;

    for (const listener of windowListeners) listener();
  },
  addEventListener: (_change: "change", listener: () => void) => {
    windowListeners.add(listener);

    return { remove: () => windowListeners.delete(listener) };
  },
};

function followWindow(listener: () => void) {
  const following = Dimensions.addEventListener("change", listener);

  return () => {
    following.remove();
  };
}

export function useWindowDimensions(): ScaledSize {
  return useSyncExternalStore(followWindow, Dimensions.get);
}

export const Platform = { constants: { reactNativeVersion: { major: 0, minor: 88, patch: 1 } } };

type ViewProps = { readonly children?: ReactNode; readonly ref?: Ref<unknown> };

export function View({ children, ref }: ViewProps): ReactNode {
  return createElement("View", { ref }, children);
}

class Value {
  interpolate(): Value {
    return this;
  }
}

export const ScrollView = View;

export const RefreshControl = View;

export const I18nManager = { isRTL: false };

export const Animated = {
  Value,
  View,
  ScrollView,
  createAnimatedComponent: <Component>(component: Component): Component => component,
  event: () => () => {},
};
