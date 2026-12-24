import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";

const OPTION = ":scope > .ui-choice-bar-option";

const COUNT = ".ui-choice-bar-count";

const LEAST_TRAVEL = 0.5;

const COUNT_ENTRANCE = [
  { opacity: 0, transform: "translateY(3px)", filter: "blur(2px)" },
  { opacity: 1, transform: "none", filter: "none" },
];

function optionsOf(bar: HTMLElement): NodeListOf<HTMLElement> {
  return bar.querySelectorAll<HTMLElement>(OPTION);
}

function travelled(option: HTMLElement): number {
  return new DOMMatrix(getComputedStyle(option).transform).m41;
}

export function useChoiceMorph(bar: RefObject<HTMLElement | null>, words: string) {
  const stood = useRef(new WeakMap<Element, number>());
  const counted = useRef(new WeakMap<Element, string>());
  const travels = useRef(new WeakMap<Element, Animation>());

  useLayoutEffect(() => {
    if (bar.current === null) return;
    const timing = tokenTiming(bar.current, MOTION_TOKEN.DURATION_FAST, MOTION_TOKEN.EASE_PANE);

    for (const option of optionsOf(bar.current)) {
      const count = option.querySelector<HTMLElement>(COUNT);
      const text = count?.textContent ?? "";
      const before = counted.current.get(option);
      const from = stood.current.get(option);
      counted.current.set(option, text);
      stood.current.set(option, option.offsetLeft);

      if (timing === undefined) continue;

      if (before !== undefined && before !== text) count?.animate(COUNT_ENTRANCE, timing);

      if (from === undefined) continue;
      const by = from + travelled(option) - option.offsetLeft;
      travels.current.get(option)?.cancel();

      if (Math.abs(by) < LEAST_TRAVEL) continue;
      const keyframes = [{ transform: `translateX(${by}px)` }, { transform: "none" }];
      travels.current.set(option, option.animate(keyframes, timing));
    }
  }, [bar, words]);

  return useCallback(
    (option: HTMLElement | null) => {
      if (option === null || !("ResizeObserver" in globalThis)) return undefined;

      const resized = new ResizeObserver(() => {
        if (bar.current === null) return;

        for (const each of optionsOf(bar.current)) stood.current.set(each, each.offsetLeft);
      });

      resized.observe(option);

      return () => resized.disconnect();
    },
    [bar],
  );
}
