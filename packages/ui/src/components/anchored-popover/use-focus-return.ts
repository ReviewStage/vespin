import { type FocusEventHandler, useEffect, useRef } from "react";
import { afterPaint } from "../../after-paint.js";

export function useFocusReturn(open: boolean): FocusEventHandler<HTMLElement> {
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;

    return () => {
      const back = opener.current;
      opener.current = null;

      if (back === null) return;
      afterPaint(() => {
        if (document.activeElement === document.body) back.focus({ preventScroll: true });
      });
    };
  }, [open]);

  return ({ currentTarget, relatedTarget }) => {
    if (relatedTarget instanceof HTMLElement && !currentTarget.contains(relatedTarget)) {
      opener.current = relatedTarget;
    }
  };
}
