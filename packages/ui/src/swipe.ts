const SPEED_WINDOW_MS = 80;

export const SWIPE_STATE = {
  WAITING: "waiting",
  CLAIMED: "claimed",
} as const;

export type SwipeState = (typeof SWIPE_STATE)[keyof typeof SWIPE_STATE];

export interface SwipeSample {
  readonly at: number;
  readonly value: number;
}

export function swipeSpeed(samples: readonly SwipeSample[]): number {
  const last = samples.at(-1);

  if (last === undefined) return 0;
  const first = samples.find((sample) => last.at - sample.at <= SPEED_WINDOW_MS);

  if (first === undefined || last.at === first.at) return 0;

  return (last.value - first.value) / (last.at - first.at);
}

export function holdSwipedTouch(
  held: { readonly x: number; readonly y: number; readonly state: SwipeState } | undefined,
  event: TouchEvent,
): void {
  const touch = event.touches[0];

  if (held === undefined || touch === undefined || !event.cancelable) return;
  const sideways = Math.abs(touch.clientX - held.x) >= Math.abs(touch.clientY - held.y);

  if (held.state === SWIPE_STATE.CLAIMED || sideways) event.preventDefault();
}
