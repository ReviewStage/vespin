const SCREEN_SCALE = 3;

export const PixelRatio = {
  getPixelSizeForLayoutSize: (size: number): number => Math.round(size * SCREEN_SCALE),
  roundToNearestPixel: (size: number): number => Math.round(size * SCREEN_SCALE) / SCREEN_SCALE,
};
