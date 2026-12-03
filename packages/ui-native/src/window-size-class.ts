export const WINDOW_SIZE_CLASS = {
  COMPACT: "compact",
  REGULAR: "regular",
} as const;

export type WindowSizeClass = (typeof WINDOW_SIZE_CLASS)[keyof typeof WINDOW_SIZE_CLASS];

const REGULAR_MIN_POINTS = 600;

export function windowSizeClass(width: number, height: number): WindowSizeClass {
  return width >= REGULAR_MIN_POINTS && height >= REGULAR_MIN_POINTS
    ? WINDOW_SIZE_CLASS.REGULAR
    : WINDOW_SIZE_CLASS.COMPACT;
}

export function heightClass(height: number): WindowSizeClass {
  return height >= REGULAR_MIN_POINTS ? WINDOW_SIZE_CLASS.REGULAR : WINDOW_SIZE_CLASS.COMPACT;
}

const SIDE_RAIL_POINTS = 1;

export function standsSideRail(
  sizeClass: WindowSizeClass,
  insets: { readonly left: number; readonly right: number },
): boolean {
  return (
    sizeClass === WINDOW_SIZE_CLASS.COMPACT &&
    Math.abs(insets.left - insets.right) > SIDE_RAIL_POINTS
  );
}
