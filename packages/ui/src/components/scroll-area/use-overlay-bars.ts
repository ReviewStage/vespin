import { type RefObject, useEffect } from "react";
import { wheelPixels } from "../../wheel-pixels.js";

const SCROLL_END_SLACK = 1;

const SCROLLING_MS = 800;

export const BAR_AXIS = { VERTICAL: "vertical", HORIZONTAL: "horizontal" } as const;

export type BarAxis = (typeof BAR_AXIS)[keyof typeof BAR_AXIS];

type Extent = { readonly offset: number; readonly view: number; readonly content: number };

function extentOf(scroller: HTMLElement, axis: BarAxis): Extent {
  return axis === BAR_AXIS.VERTICAL
    ? {
        offset: scroller.scrollTop,
        view: scroller.clientHeight,
        content: scroller.scrollHeight,
      }
    : {
        offset: Math.abs(scroller.scrollLeft),
        view: scroller.clientWidth,
        content: scroller.scrollWidth,
      };
}

function placeBar(bar: HTMLElement, { offset, view, content }: Extent): void {
  const past = content - view;
  const overflows = past > SCROLL_END_SLACK;
  bar.toggleAttribute("data-overflows", overflows);

  if (!overflows) return;
  const at = Math.min(1, Math.max(0, offset / past));
  bar.style.setProperty("--ui-scroll-bar-share", String(view / content));
  bar.style.setProperty("--ui-scroll-bar-at", String(at));
}

function dragBar(scroller: HTMLElement, bar: HTMLElement, axis: BarAxis, signal: AbortSignal) {
  const thumb = bar.firstElementChild;

  if (!(thumb instanceof HTMLElement)) return;
  const vertical = axis === BAR_AXIS.VERTICAL;
  let from: { readonly pointer: number; readonly offset: number } | undefined;

  thumb.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0) return;
      thumb.setPointerCapture(event.pointerId);
      from = {
        pointer: vertical ? event.clientY : event.clientX,
        offset: vertical ? scroller.scrollTop : scroller.scrollLeft,
      };
    },
    { signal },
  );
  thumb.addEventListener(
    "pointermove",
    (event) => {
      if (from === undefined) return;
      const track = bar.getBoundingClientRect();
      const held = thumb.getBoundingClientRect();
      const room = vertical ? track.height - held.height : track.width - held.width;

      if (room <= 0) return;
      const moved = (vertical ? event.clientY : event.clientX) - from.pointer;
      const { view, content } = extentOf(scroller, axis);
      const offset = from.offset + (moved / room) * (content - view);

      if (vertical) scroller.scrollTop = offset;
      else scroller.scrollLeft = offset;
    },
    { signal },
  );
  thumb.addEventListener(
    "lostpointercapture",
    () => {
      from = undefined;
    },
    { signal },
  );
  thumb.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
  thumb.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      scroller.scrollBy({
        left: wheelPixels(event, event.deltaX, scroller.clientWidth),
        top: wheelPixels(event, event.deltaY, scroller.clientHeight),
        behavior: "instant",
      });
    },
    { signal, passive: false },
  );
}

export function useOverlayBars(frame: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const box = frame.current;
    const scroller = box?.firstElementChild;

    if (box === null || !(scroller instanceof HTMLElement)) return undefined;
    const heard = new AbortController();
    const { signal } = heard;

    const bars = Object.values(BAR_AXIS).flatMap((axis) => {
      const bar = box.querySelector<HTMLElement>(`:scope > .ui-scroll-bar[data-axis="${axis}"]`);

      return bar === null ? [] : [{ axis, bar }];
    });

    const place = () => {
      const extents = bars.map(({ axis, bar }) => ({
        axis,
        bar,
        extent: extentOf(scroller, axis),
      }));

      for (const { axis, bar, extent } of extents) {
        placeBar(bar, extent);

        if (axis === BAR_AXIS.HORIZONTAL) continue;
        const { offset, view, content } = extent;
        box.toggleAttribute("data-more-above", offset > SCROLL_END_SLACK);
        box.toggleAttribute("data-more-below", content - view - offset > SCROLL_END_SLACK);
      }
    };

    let steered = false;
    let rest: ReturnType<typeof setTimeout> | undefined;

    const steer = () => {
      steered = true;
    };

    const settle = () => {
      steered = false;
      box.removeAttribute("data-scrolling");
    };

    scroller.addEventListener(
      "scroll",
      () => {
        place();

        if (!steered) return;
        box.setAttribute("data-scrolling", "");
        clearTimeout(rest);
        rest = setTimeout(settle, SCROLLING_MS);
      },
      { signal, passive: true },
    );
    scroller.addEventListener("wheel", steer, { signal, passive: true });
    scroller.addEventListener("keydown", steer, { signal });
    box.addEventListener("pointerenter", place, { signal });

    for (const { axis, bar } of bars) dragBar(scroller, bar, axis, signal);

    const sized = new ResizeObserver(place);

    const watch = () => {
      sized.disconnect();
      sized.observe(scroller);

      for (const child of scroller.children) sized.observe(child);
    };

    const held = new MutationObserver(watch);
    held.observe(scroller, { childList: true });
    watch();

    return () => {
      heard.abort();
      clearTimeout(rest);
      sized.disconnect();
      held.disconnect();
    };
  }, [frame]);
}
