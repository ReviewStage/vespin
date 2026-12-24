import { useLayoutEffect, useRef } from "react";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";

export const COMBOBOX_LIST_SLOT = "combobox-list";

interface HighlightBox {
  readonly top: number;
  readonly height: number;
}

const LEFT = new WeakMap<Element, HighlightBox>();

function boxIn(list: Element, highlight: Element): HighlightBox {
  const { top, height } = highlight.getBoundingClientRect();

  return { top: top - list.getBoundingClientRect().top + list.scrollTop, height };
}

function glide(highlight: HTMLElement, from: HighlightBox, to: HighlightBox): void {
  const timing = tokenTiming(highlight, MOTION_TOKEN.DURATION_FAST, MOTION_TOKEN.SPRING_FAST);

  if (timing === undefined) return;
  highlight.animate(
    [
      { transform: `translateY(${from.top - to.top}px)`, height: `${from.height}px` },
      { transform: "none", height: `${to.height}px` },
    ],
    timing,
  );
}

export function OptionHighlight(): React.JSX.Element {
  const held = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const highlight = held.current;
    const list = highlight?.closest(`[data-slot="${COMBOBOX_LIST_SLOT}"]`);

    if (highlight === null || list === null || list === undefined) return;
    const from = LEFT.get(list);

    if (from !== undefined) glide(highlight, from, boxIn(list, highlight));

    return () => {
      LEFT.set(list, boxIn(list, highlight));
      queueMicrotask(() => LEFT.delete(list));
    };
  }, []);

  return (
    <span
      ref={held}
      className="ui-combobox-option-highlight pointer-events-none absolute inset-x-0 top-0 -z-1 h-full rounded-menu-row bg-secondary"
      aria-hidden="true"
    />
  );
}
