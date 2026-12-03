import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

const END_PX = 2;

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
  "Tab",
]);

function gapOf(box: HTMLElement): number {
  return box.scrollHeight - box.clientHeight - box.scrollTop;
}

export function standsAtEnd(box: HTMLElement): boolean {
  return gapOf(box) <= END_PX;
}

function inView(box: HTMLElement, shown: Element | Range): boolean {
  const view = box.getBoundingClientRect();
  const at = shown.getBoundingClientRect();

  return at.bottom > view.top && at.top < view.bottom;
}

type SelectionAt = readonly [Node | null, number, Node | null, number];

function selectionNow(): SelectionAt {
  const range = document.getSelection();

  return [
    range?.anchorNode ?? null,
    range?.anchorOffset ?? 0,
    range?.focusNode ?? null,
    range?.focusOffset ?? 0,
  ];
}

function boxToEnd(box: HTMLElement): void {
  box.scrollTop = box.scrollHeight - box.clientHeight;
}

export interface EndAnchor {
  readonly stuck: boolean;
  readonly stick: () => void;
  readonly release: () => void;
}

export function useEndAnchor({
  scroller,
  content,
  toEnd,
  opensStuck = true,
}: {
  scroller: RefObject<HTMLElement | null>;
  content: RefObject<HTMLElement | null>;
  toEnd?: (() => boolean) | undefined;
  opensStuck?: boolean | undefined;
}): EndAnchor {
  const [stuck, setStuck] = useState(opensStuck);
  const held = useRef(opensStuck);
  const openedAway = useRef(!opensStuck);
  const moveTo = useRef(toEnd);
  moveTo.current = toEnd;

  const hold = useCallback((at: boolean) => {
    held.current = at;
    setStuck(at);
  }, []);

  const pin = useCallback(() => {
    const box = scroller.current;

    if (box === null || box.clientHeight === 0 || gapOf(box) <= 0) return;

    if (moveTo.current?.() !== true) boxToEnd(box);
  }, [scroller]);

  const stick = useCallback(() => {
    hold(true);
    pin();
  }, [hold, pin]);

  const release = useCallback(() => hold(false), [hold]);

  useEffect(() => {
    const box = scroller.current;

    if (box === null) return undefined;

    const heard = new ResizeObserver(() => {
      if (held.current) pin();
      else if (openedAway.current && box.clientHeight > 0 && standsAtEnd(box)) hold(true);

      if (box.clientHeight > 0) openedAway.current = false;
    });

    heard.observe(box);
    const inside = content.current;

    if (inside !== null) heard.observe(inside, { box: "border-box" });

    return () => heard.disconnect();
  }, [scroller, content, pin, hold]);

  useEffect(() => {
    const box = scroller.current;

    if (box === null) return undefined;
    let last = box.scrollTop;
    let touchY: number | undefined;
    let pressed = false;
    let keyed = false;
    let focusMoved = false;
    let selectionSeen = selectionNow();

    const away = () => {
      if (held.current) hold(false);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0 && box.scrollHeight > box.clientHeight) away();
    };

    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY;
    };

    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;

      if (touchY !== undefined && y !== undefined && y > touchY) away();
      touchY = y;
    };

    const onTouchEnd = () => {
      touchY = undefined;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 0) pressed = true;
    };

    const onPointerUp = () => {
      pressed = false;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) keyed = true;
    };

    const onKeyUp = () => {
      keyed = false;
    };

    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== box) focusMoved = true;
    };

    const broughtIn = (selection: SelectionAt): boolean => {
      const focused = document.activeElement;
      const range = document.getSelection();

      if (focusMoved && focused !== null && focused !== box && box.contains(focused)) {
        return inView(box, focused);
      }

      const [anchorNode, anchorOffset, focusNode, focusOffset] = selection;
      const [wasAnchor, wasAnchorOffset, wasFocus, wasFocusOffset] = selectionSeen;

      const selectionMoved =
        focusNode !== null &&
        box.contains(focusNode) &&
        (anchorNode !== wasAnchor ||
          anchorOffset !== wasAnchorOffset ||
          focusNode !== wasFocus ||
          focusOffset !== wasFocusOffset);

      return (
        selectionMoved && range !== null && range.rangeCount > 0 && inView(box, range.getRangeAt(0))
      );
    };

    const onScroll = () => {
      const top = box.scrollTop;
      const up = top < last;
      last = top;
      const reading = pressed || keyed || touchY !== undefined;
      const atEnd = standsAtEnd(box);
      const selection = selectionNow();

      if ((reading && up) || (!atEnd && !reading && broughtIn(selection))) away();
      focusMoved = false;
      selectionSeen = selection;

      if (atEnd) {
        if (!held.current) hold(true);
      } else if (held.current && !reading) {
        pin();
      }
    };

    box.addEventListener("wheel", onWheel, { passive: true });
    box.addEventListener("touchstart", onTouchStart, { passive: true });
    box.addEventListener("touchmove", onTouchMove, { passive: true });
    box.addEventListener("touchend", onTouchEnd, { passive: true });
    box.addEventListener("pointerdown", onPointerDown);
    box.addEventListener("keydown", onKeyDown);
    box.addEventListener("keyup", onKeyUp);
    box.addEventListener("focusin", onFocusIn);
    box.addEventListener("scroll", onScroll, { passive: true });
    globalThis.addEventListener("pointerup", onPointerUp);
    globalThis.addEventListener("pointercancel", onPointerUp);

    return () => {
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("touchstart", onTouchStart);
      box.removeEventListener("touchmove", onTouchMove);
      box.removeEventListener("touchend", onTouchEnd);
      box.removeEventListener("pointerdown", onPointerDown);
      box.removeEventListener("keydown", onKeyDown);
      box.removeEventListener("keyup", onKeyUp);
      box.removeEventListener("focusin", onFocusIn);
      box.removeEventListener("scroll", onScroll);
      globalThis.removeEventListener("pointerup", onPointerUp);
      globalThis.removeEventListener("pointercancel", onPointerUp);
    };
  }, [scroller, hold, pin]);

  return { stuck, stick, release };
}
