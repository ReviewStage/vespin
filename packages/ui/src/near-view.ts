import { useCallback, useState } from "react";

const NEAR_MARGIN = "100% 0px";

const SCROLLING: ReadonlySet<string> = new Set(["auto", "scroll", "overlay"]);

export interface NearView {
  readonly near: boolean;
  readonly height: number | undefined;
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (SCROLLING.has(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) {
      return at;
    }
  }

  return null;
}

function standsNear(box: DOMRect, root: HTMLElement | null): boolean {
  const shown = root?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
  const room = shown.bottom - shown.top;

  return box.bottom >= shown.top - room && box.top <= shown.bottom + room;
}

function drawnAt(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

export function useNearView(
  holds?: (element: HTMLElement) => boolean,
  farAt?: number,
): [(element: HTMLElement | null) => (() => void) | undefined, NearView] {
  const [view, setView] = useState<NearView>(() => ({
    near: typeof IntersectionObserver === "undefined",
    height: farAt,
  }));

  const place = useCallback(
    (element: HTMLElement | null) => {
      if (element === null || typeof IntersectionObserver === "undefined") return undefined;
      const root = scrollerOf(element);

      const follow = (near: boolean, box: DOMRectReadOnly) => {
        if (!drawnAt(element) || (!near && holds?.(element) === true)) return;

        setView((now) => {
          if (near) return now.near ? now : { near, height: now.height };

          return !now.near && now.height !== undefined ? now : { near, height: box.height };
        });
      };

      const first = element.getBoundingClientRect();

      if (standsNear(first, root)) follow(true, first);

      const askAgain = () => {
        observer.unobserve(element);
        observer.observe(element);
      };

      const left = (event: FocusEvent) => {
        if (!(event.relatedTarget instanceof Node && element.contains(event.relatedTarget))) {
          askAgain();
        }
      };

      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries.at(-1);

          if (entry !== undefined) follow(entry.isIntersecting, entry.boundingClientRect);
        },
        { root, rootMargin: NEAR_MARGIN },
      );

      observer.observe(element);

      const sized =
        typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(askAgain);

      sized?.observe(element);

      if (holds !== undefined) element.addEventListener("focusout", left);

      return () => {
        observer.disconnect();
        sized?.disconnect();
        element.removeEventListener("focusout", left);
      };
    },
    [holds],
  );

  return [place, view];
}
