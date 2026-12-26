export interface SwipeAxisLock {
  readonly horizontalActivation: number;
  readonly verticalFail: number;
  readonly horizontalSlope: number;
}

export const SWIPE_AXIS_LOCK: SwipeAxisLock = {
  horizontalActivation: 16,
  verticalFail: 10,
  horizontalSlope: 1.75,
};

export interface SwipeCardGestureState {
  readonly dictating: boolean;
  readonly composerFocused: boolean;
  readonly keyboardUp: boolean;
}

export function swipeCardDragEnabled(state: SwipeCardGestureState): boolean {
  return !state.dictating && !state.composerFocused && !state.keyboardUp;
}
