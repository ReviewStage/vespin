export const PINNED_REACH = 48;

export const THREAD_ANCHOR = { TOP: "top", BOTTOM: "bottom" } as const;

type ThreadAnchor = (typeof THREAD_ANCHOR)[keyof typeof THREAD_ANCHOR];

export const SCROLL_PHASE = {
  IDLE: "idle",
  TRACKING: "tracking",
  INTERACTING: "interacting",
  DECELERATING: "decelerating",
  ANIMATING: "animating",
} as const;

type ThreadScrollPhase = (typeof SCROLL_PHASE)[keyof typeof SCROLL_PHASE];

export type ThreadPin = {
  readonly pinned: boolean;
  readonly touched: boolean;
};

export function openedPin(atEnd: boolean): ThreadPin {
  return { pinned: atEnd, touched: false };
}

export function pinnedToEnd(): ThreadPin {
  return { pinned: true, touched: false };
}

export function readerScrolls(phase: ThreadScrollPhase): boolean {
  return phase === SCROLL_PHASE.TRACKING || phase === SCROLL_PHASE.INTERACTING;
}

export function pinOnPhase(pin: ThreadPin, phase: ThreadScrollPhase, fromEnd: number): ThreadPin {
  if (readerScrolls(phase)) return { pinned: false, touched: true };

  if (phase === SCROLL_PHASE.DECELERATING) return { pinned: false, touched: true };

  if (phase === SCROLL_PHASE.IDLE && pin.touched) {
    return { pinned: fromEnd <= PINNED_REACH, touched: false };
  }

  return pin;
}

export function sizeChangeAnchor(pin: ThreadPin, olderShown: boolean): ThreadAnchor {
  return pin.pinned || olderShown ? THREAD_ANCHOR.BOTTOM : THREAD_ANCHOR.TOP;
}
