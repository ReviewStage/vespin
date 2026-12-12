import { type RefObject, useEffect, useRef } from "react";

const FLING = {
  SLOP: 8,
  LEAN: 1.5,
  WALK_SHARE: 0.3,
  PROJECT_MS: 160,
  SPEED_WINDOW_MS: 80,
  OUT_GRACE_MS: 50,
} as const;

export const CARD_FLING = {
  BACK: "back",
  ON: "on",
} as const;

export type CardFling = (typeof CARD_FLING)[keyof typeof CARD_FLING];

const DRAG_ATTRIBUTE = "data-dragging";
const FLUNG_ATTRIBUTE = "data-flung";
const OFFSET_PROPERTY = "--ui-card-stack-offset";
const LEAN_PROPERTY = "--ui-card-stack-lean";

const KEEPS_POINTER =
  'button, a, input, textarea, select, summary, [contenteditable="true"], [role="button"], [role="slider"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';

const DRAG = {
  WAITING: "waiting",
  CLAIMED: "claimed",
} as const;

type DragState = (typeof DRAG)[keyof typeof DRAG];

interface Sample {
  readonly at: number;
  readonly offset: number;
}

interface Drag {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  state: DragState;
  readonly samples: Sample[];
}

export interface CardFlingOptions {
  readonly enabled: boolean;
  readonly card: RefObject<HTMLElement | null>;
  readonly cardKey: string;
  readonly onFling: (fling: CardFling) => (() => void) | undefined;
}

function speed(samples: readonly Sample[]): number {
  const last = samples.at(-1);

  if (last === undefined) return 0;
  const first = samples.find((sample) => last.at - sample.at <= FLING.SPEED_WINDOW_MS);

  if (first === undefined || last.at === first.at) return 0;

  return (last.offset - first.offset) / (last.at - first.at);
}

function flingOnRelease(offset: number, velocity: number, width: number): CardFling | undefined {
  const landed = offset + velocity * FLING.PROJECT_MS;

  if (Math.abs(landed) <= width * FLING.WALK_SHARE) return undefined;

  return landed > 0 ? CARD_FLING.ON : CARD_FLING.BACK;
}

function unlean(card: HTMLElement): void {
  card.style.removeProperty(OFFSET_PROPERTY);
  card.style.removeProperty(LEAN_PROPERTY);
}

function exitMs(card: HTMLElement): number {
  const longest = getComputedStyle(card)
    .transitionDuration.split(",")
    .map((each) => Number.parseFloat(each) * (each.trim().endsWith("ms") ? 1 : 1000))
    .filter(Number.isFinite);

  return Math.max(0, ...longest);
}

function ownsWords(target: Element): boolean {
  return [...target.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
  );
}

export function flingCardOut(card: HTMLElement | null, fling: CardFling, then: () => void): void {
  if (card === null) {
    then();

    return;
  }

  if (card.hasAttribute(FLUNG_ATTRIBUTE)) return;
  card.setAttribute(FLUNG_ATTRIBUTE, fling);
  window.setTimeout(() => {
    card.removeAttribute(FLUNG_ATTRIBUTE);
    unlean(card);
    then();
  }, exitMs(card) + FLING.OUT_GRACE_MS);
}

export function useCardFling(options: CardFlingOptions): void {
  const latest = useRef(options);
  latest.current = options;
  const drag = useRef<Drag | undefined>(undefined);
  const dragged = useRef(false);
  const { enabled, card, cardKey } = options;

  useEffect(() => {
    const box = card.current;

    if (!enabled || box === null) return;

    const settle = () => {
      drag.current = undefined;
      box.removeAttribute(DRAG_ATTRIBUTE);
    };

    const down = (event: PointerEvent) => {
      dragged.current = false;
      const target = event.target;

      if (!event.isPrimary || event.button !== 0) return;

      if (!(target instanceof Element) || target.closest(KEEPS_POINTER) !== null) return;

      if (event.pointerType === "mouse" && ownsWords(target)) return;
      drag.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        width: Math.max(1, box.getBoundingClientRect().width),
        state: DRAG.WAITING,
        samples: [{ at: event.timeStamp, offset: 0 }],
      };
    };

    const move = (event: PointerEvent) => {
      const held = drag.current;

      if (held === undefined || held.pointerId !== event.pointerId) return;
      const dx = event.clientX - held.x;
      const dy = event.clientY - held.y;

      if (held.state === DRAG.WAITING) {
        if (Math.abs(dx) < FLING.SLOP && Math.abs(dy) < FLING.SLOP) return;

        if (Math.abs(dx) < Math.abs(dy) * FLING.LEAN) {
          drag.current = undefined;

          return;
        }

        held.state = DRAG.CLAIMED;
        box.setAttribute(DRAG_ATTRIBUTE, "");
        window.getSelection()?.removeAllRanges();
      }

      event.preventDefault();
      held.samples.push({ at: event.timeStamp, offset: dx });
      box.style.setProperty(OFFSET_PROPERTY, `${String(dx)}px`);
      box.style.setProperty(LEAN_PROPERTY, String(Math.max(-1, Math.min(1, dx / held.width))));
    };

    const up = (event: PointerEvent) => {
      const held = drag.current;

      if (held === undefined || held.pointerId !== event.pointerId) return;
      settle();

      if (held.state !== DRAG.CLAIMED) return;
      dragged.current = true;
      const offset = event.clientX - held.x;
      held.samples.push({ at: event.timeStamp, offset });

      const fling =
        event.type === "pointerup"
          ? flingOnRelease(offset, speed(held.samples), held.width)
          : undefined;

      if (fling === undefined) {
        unlean(box);

        return;
      }

      const act = latest.current.onFling(fling);

      if (act === undefined) unlean(box);
      else flingCardOut(box, fling, act);
    };

    const click = (event: MouseEvent) => {
      if (!dragged.current) return;
      dragged.current = false;
      event.preventDefault();
      event.stopPropagation();
    };

    const touchMove = (event: TouchEvent) => {
      if (drag.current?.state === DRAG.CLAIMED && event.cancelable) event.preventDefault();
    };

    box.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    box.addEventListener("click", click, { capture: true });
    box.addEventListener("touchmove", touchMove, { passive: false });

    return () => {
      box.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      box.removeEventListener("click", click, { capture: true });
      box.removeEventListener("touchmove", touchMove);
      settle();
      unlean(box);
    };
  }, [enabled, card, cardKey]);
}
