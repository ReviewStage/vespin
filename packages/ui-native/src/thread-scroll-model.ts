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
  readonly before: boolean | undefined;
  readonly dragged: boolean;
};

type ThreadOpening = {
  readonly at: string | undefined;
  readonly anchor: ThreadAnchor;
  readonly pin: ThreadPin;
};

type ScrolledAt = {
  readonly contentHeight: number;
  readonly contentOffsetY: number;
  readonly containerHeight: number;
  readonly contentInsets: { readonly bottom: number };
};

export function fromEndOf(at: ScrolledAt): number {
  return at.contentHeight + at.contentInsets.bottom - at.containerHeight - at.contentOffsetY;
}

export function openedPin(atEnd: boolean): ThreadPin {
  return { pinned: atEnd, before: undefined, dragged: false };
}

export function threadOpening(
  messages: readonly { readonly id: string }[],
  focusMessage: string | undefined,
): ThreadOpening {
  const at = messages.find((message) => message.id === focusMessage)?.id;

  return {
    at,
    anchor: at === undefined ? THREAD_ANCHOR.BOTTOM : THREAD_ANCHOR.TOP,
    pin: openedPin(focusMessage === undefined),
  };
}

export function pinnedToEnd(): ThreadPin {
  return openedPin(true);
}

export function readerScrolls(phase: ThreadScrollPhase): boolean {
  return phase === SCROLL_PHASE.TRACKING || phase === SCROLL_PHASE.INTERACTING;
}

export function pinOnPhase(pin: ThreadPin, phase: ThreadScrollPhase, fromEnd: number): ThreadPin {
  const before = pin.before ?? pin.pinned;

  if (phase === SCROLL_PHASE.TRACKING) return { pinned: false, before, dragged: pin.dragged };

  if (phase === SCROLL_PHASE.INTERACTING || phase === SCROLL_PHASE.DECELERATING) {
    return { pinned: false, before, dragged: true };
  }

  if (phase !== SCROLL_PHASE.IDLE) return pin;

  if (pin.dragged) return openedPin(fromEnd <= PINNED_REACH);

  return pin.before === undefined ? pin : openedPin(pin.before);
}

export function sizeChangeAnchor(pin: ThreadPin, olderShown: boolean): ThreadAnchor {
  return pin.pinned || olderShown ? THREAD_ANCHOR.BOTTOM : THREAD_ANCHOR.TOP;
}
