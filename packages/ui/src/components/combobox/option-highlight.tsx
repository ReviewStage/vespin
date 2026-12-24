import { useLayoutEffect, useRef } from "react";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";

export const COMBOBOX_LIST_SLOT = "combobox-list";

const LEFT = new WeakMap<Element, number>();

function topIn(list: Element, highlight: Element): number {
  return highlight.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
}

function glide(highlight: HTMLElement, from: number, to: number): void {
  const timing = tokenTiming(highlight, MOTION_TOKEN.DURATION_GLIDE, MOTION_TOKEN.EASE_GLIDE);

  if (timing === undefined) return;
  highlight.animate([{ transform: `translateY(${from - to}px)` }, { transform: "none" }], timing);
}

export function OptionHighlight(): React.JSX.Element {
  const held = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const highlight = held.current;
    const list = highlight?.closest(`[data-slot="${COMBOBOX_LIST_SLOT}"]`);

    if (highlight === null || list === null || list === undefined) return;
    const from = LEFT.get(list);

    if (from !== undefined) glide(highlight, from, topIn(list, highlight));

    return () => {
      LEFT.set(list, topIn(list, highlight));
      queueMicrotask(() => LEFT.delete(list));
    };
  }, []);

  return (
    <span
      ref={held}
      className="ui-combobox-option-highlight pointer-events-none absolute inset-x-0 top-0 -z-1 h-full rounded-menu-row bg-muted"
      aria-hidden="true"
    />
  );
}
