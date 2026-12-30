import type { ReactNode } from "react";

const SCREEN_SCALE = 3;

export const PixelRatio = {
  getPixelSizeForLayoutSize: (size: number): number => Math.round(size * SCREEN_SCALE),
  roundToNearestPixel: (size: number): number => Math.round(size * SCREEN_SCALE) / SCREEN_SCALE,
};

export const Platform = { constants: { reactNativeVersion: { major: 0, minor: 88, patch: 1 } } };

export function View({ children }: { readonly children?: ReactNode }): ReactNode {
  return children;
}

class Value {
  interpolate(): Value {
    return this;
  }
}

export const Animated = { Value, View };
