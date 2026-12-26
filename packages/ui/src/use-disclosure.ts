import { useCallback, useLayoutEffect, useRef, useState } from "react";

export interface Disclosure {
  readonly mounted: boolean;
  readonly leaving: boolean;
  readonly ref: (element: HTMLElement | null) => void;
}

function runningMotions(element: HTMLElement): Animation[] {
  return "getAnimations" in element ? element.getAnimations() : [];
}

export function whenMotionsEnd(
  element: HTMLElement | null,
  done: () => void,
): (() => void) | undefined {
  const motions = element === null ? [] : runningMotions(element);

  if (motions.length === 0) {
    done();

    return undefined;
  }

  let current = true;
  const left = new Set(motions);

  for (const motion of motions) {
    const ended = () => {
      left.delete(motion);

      if (current && left.size === 0) done();
    };

    motion.addEventListener("finish", ended, { once: true });
    motion.addEventListener("cancel", ended, { once: true });
  }

  return () => {
    current = false;
  };
}

export function useDisclosure(open: boolean, onGone?: () => void): Disclosure {
  const [was, setWas] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const held = useRef<HTMLElement | null>(null);
  const gone = useRef(onGone);
  gone.current = onGone;

  const ref = useCallback((element: HTMLElement | null) => {
    held.current = element;
  }, []);

  if (open !== was) {
    setWas(open);
    setLeaving(!open);
  }

  useLayoutEffect(() => {
    if (!leaving) return undefined;

    return whenMotionsEnd(held.current, () => {
      setLeaving(false);
      gone.current?.();
    });
  }, [leaving]);

  return { mounted: open || leaving, leaving, ref };
}
