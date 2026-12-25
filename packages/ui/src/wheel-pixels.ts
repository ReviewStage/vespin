const WHEEL_DELTA = {
  PIXEL: 0,
  LINE: 1,
  PAGE: 2,
} as const;

const WHEEL_LINE_PX = 16;

export function wheelPixels(event: WheelEvent, delta: number, page: number): number {
  if (event.deltaMode === WHEEL_DELTA.LINE) return delta * WHEEL_LINE_PX;

  if (event.deltaMode === WHEEL_DELTA.PAGE) return delta * page;

  return delta;
}
