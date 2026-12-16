const TRANSITION_SETTLE_FALLBACK_MS = 600;

export interface PushTransitionEvents {
  readonly onStart: (listener: (closing: boolean) => void) => () => void;
  readonly onEnd: (listener: (closing: boolean) => void) => () => void;
  readonly afterInteractions: (run: () => void) => () => void;
  readonly setTimeout: (run: () => void, ms: number) => () => void;
}

export function scheduleAfterPushTransition(
  events: PushTransitionEvents,
  onSettled: () => void,
  options: {
    readonly expectTransition: boolean;
    readonly fallbackMs?: number | undefined;
  },
): () => void {
  const fallbackMs = options.fallbackMs ?? TRANSITION_SETTLE_FALLBACK_MS;
  let done = false;
  let transitioning = options.expectTransition;
  let stopStart: (() => void) | undefined;
  let stopEnd: (() => void) | undefined;
  let stopInteractions: (() => void) | undefined;
  let stopFallback: (() => void) | undefined;

  const dispose = () => {
    stopStart?.();
    stopEnd?.();
    stopInteractions?.();
    stopFallback?.();
    stopStart = undefined;
    stopEnd = undefined;
    stopInteractions = undefined;
    stopFallback = undefined;
  };

  const finish = () => {
    if (done) return;
    done = true;
    dispose();
    onSettled();
  };

  if (options.expectTransition) {
    stopFallback = events.setTimeout(finish, fallbackMs);
  }

  stopStart = events.onStart((closing) => {
    if (closing || done) return;
    transitioning = true;
    stopFallback ??= events.setTimeout(finish, fallbackMs);
  });

  if (!done) {
    stopEnd = events.onEnd((closing) => {
      if (!closing) finish();
    });
  }

  if (!done && !options.expectTransition) {
    stopInteractions = events.afterInteractions(() => {
      if (!transitioning) finish();
    });
  }

  return () => {
    done = true;
    dispose();
  };
}
