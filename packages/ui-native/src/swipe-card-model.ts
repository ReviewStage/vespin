export const SWIPE_AXIS_DECISION = {
  UNDECIDED: "undecided",
  HORIZONTAL: "horizontal",
  VERTICAL: "vertical",
} as const;

export type SwipeAxisDecision = (typeof SWIPE_AXIS_DECISION)[keyof typeof SWIPE_AXIS_DECISION];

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

export function decideSwipeAxis(
  across: number,
  down: number,
  lock: SwipeAxisLock = SWIPE_AXIS_LOCK,
): SwipeAxisDecision {
  const absAcross = Math.abs(across);
  const absDown = Math.abs(down);

  if (absAcross >= lock.horizontalActivation && absAcross >= absDown * lock.horizontalSlope) {
    return SWIPE_AXIS_DECISION.HORIZONTAL;
  }

  if (absDown >= lock.verticalFail && absAcross < absDown * lock.horizontalSlope) {
    return SWIPE_AXIS_DECISION.VERTICAL;
  }

  return SWIPE_AXIS_DECISION.UNDECIDED;
}

export function swipeCardDragEnabled(state: SwipeCardGestureState): boolean {
  return !state.dictating && !state.composerFocused && !state.keyboardUp;
}
