import { useMemo, useRef } from "react";

interface Touch {
  readonly pageX: number;
  readonly pageY: number;
}

interface TouchEvent {
  readonly nativeEvent: Touch;
}

export interface OpenSwipe {
  readonly close: () => void;
  readonly standsOpen: () => boolean;
  readonly ownsTouch: (touch: Touch) => boolean;
}

const TAP_SLOP = 10;

export function useOpenSwipe() {
  const open = useRef<OpenSwipe | undefined>(undefined);
  const began = useRef<Touch | undefined>(undefined);

  return useMemo(() => {
    const close = () => {
      open.current?.close();
      open.current = undefined;
    };

    const taps = {
      onTouchStart: ({ nativeEvent }: TouchEvent) => {
        const swipe = open.current;

        began.current =
          swipe?.standsOpen() === true && !swipe.ownsTouch(nativeEvent) ? nativeEvent : undefined;
      },
      onTouchEnd: ({ nativeEvent: { pageX, pageY } }: TouchEvent) => {
        const from = began.current;
        began.current = undefined;

        if (from === undefined) return;

        if (Math.hypot(pageX - from.pageX, pageY - from.pageY) <= TAP_SLOP) close();
      },
      onTouchCancel: () => {
        began.current = undefined;
      },
    };

    return { open, close, taps };
  }, []);
}
