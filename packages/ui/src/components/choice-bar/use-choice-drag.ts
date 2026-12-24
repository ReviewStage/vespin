import {
  type PointerEvent,
  type PointerEventHandler,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

const DRAG_THRESHOLD = 4;

const OPTION = ".ui-choice-bar-option";

const PRESSED_ATTRIBUTE = "data-pressed";

function isChosen(option: HTMLElement): boolean {
  return option.ariaSelected === "true" || option.ariaChecked === "true";
}

function nearestOption(bar: HTMLElement, x: number): HTMLElement | undefined {
  let nearest: HTMLElement | undefined;
  let least = Number.POSITIVE_INFINITY;

  for (const option of bar.querySelectorAll<HTMLElement>(OPTION)) {
    const box = option.getBoundingClientRect();
    const away = Math.max(box.left - x, x - box.right, 0);

    if (away >= least) continue;
    least = away;
    nearest = option;
  }

  return nearest?.matches(":disabled") === true ? undefined : nearest;
}

export function useChoiceDrag(
  byTouch: boolean,
  onLand: (option: HTMLElement) => void,
): PointerEventHandler<HTMLElement> {
  const latest = useRef(onLand);
  const release = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    latest.current = onLand;
  });
  useEffect(() => () => release.current?.(), []);

  return (event: PointerEvent<HTMLElement>) => {
    const bar = event.currentTarget;
    const { pointerId, clientX: from } = event;
    const target = event.target instanceof Element ? event.target : null;
    const pressed = target?.closest<HTMLElement>(OPTION) ?? null;

    if (event.button !== 0 || release.current !== undefined) return;

    if (pressed === null || pressed.matches(":disabled")) return;
    const held = isChosen(pressed);

    if (event.pointerType === "touch" && !(byTouch && held)) return;
    let landed = held ? pressed : undefined;
    let dragging = false;

    if (held) bar.setAttribute(PRESSED_ATTRIBUTE, "");

    const move = (moved: globalThis.PointerEvent) => {
      if (moved.pointerId !== pointerId) return;

      if (!dragging) {
        if (Math.abs(moved.clientX - from) < DRAG_THRESHOLD) return;
        dragging = true;
        bar.setPointerCapture(pointerId);
        bar.setAttribute(PRESSED_ATTRIBUTE, "");
      }

      const option = nearestOption(bar, moved.clientX);

      if (option === undefined || option === landed) return;
      landed = option;
      latest.current(option);
    };

    const end = (ended: globalThis.PointerEvent) => {
      if (ended.pointerId === pointerId) release.current?.();
    };

    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    release.current = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      bar.removeAttribute(PRESSED_ATTRIBUTE);
      release.current = undefined;
    };
  };
}
