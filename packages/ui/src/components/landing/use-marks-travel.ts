import { type RefObject, useEffect, useRef } from "react";
import { useMotionHeld } from "../../use-motion-held.js";

const TRAVEL = {
  PIXELS_PER_SECOND: 40,
  START_SECONDS: 0.7,
  STOP_SECONDS: 0.32,
  FLING_SECONDS: 0.55,
  FLING_FROM: 120,
  FLING_MOST: 2400,
  LONGEST_FRAME_SECONDS: 0.05,
} as const;

const DRAG = {
  SLOP: 4,
  REST_MS: 80,
  SMOOTHING: 0.4,
} as const;

const DRAGGING_ATTRIBUTE = "data-dragging";

interface Drag {
  readonly pointerId: number;
  x: number;
  at: number;
  moved: number;
}

export interface MarksTravel {
  readonly strip: RefObject<HTMLDivElement | null>;
  readonly track: RefObject<HTMLDivElement | null>;
  readonly run: RefObject<HTMLUListElement | null>;
}

function easedVelocity(velocity: number, hovered: boolean, seconds: number): number {
  const target = hovered ? 0 : TRAVEL.PIXELS_PER_SECOND;
  const settle = hovered ? TRAVEL.STOP_SECONDS : TRAVEL.START_SECONDS;
  const flung = Math.abs(velocity - target) > TRAVEL.FLING_FROM;
  const over = flung ? TRAVEL.FLING_SECONDS : settle;

  return velocity + (target - velocity) * (1 - Math.exp(-seconds / over));
}

function travelMarks(strip: HTMLElement, track: HTMLElement, run: HTMLElement): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  let offset = 0;
  let velocity = 0;
  let width = 0;
  let hovered = false;
  let drag: Drag | undefined;
  let frame: number | undefined;
  let last: number | undefined;

  const step = (now: number) => {
    const seconds =
      last === undefined ? 0 : Math.min(TRAVEL.LONGEST_FRAME_SECONDS, (now - last) / 1000);

    last = now;

    if (drag === undefined) {
      velocity = easedVelocity(velocity, hovered, seconds);
      offset += velocity * seconds;
    }

    if (width > 0) {
      offset = ((offset % width) + width) % width;
      track.style.transform = `translateX(${-offset}px)`;
    }

    frame = requestAnimationFrame(step);
  };

  const rest = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    last = undefined;
  };

  const sized = new ResizeObserver(() => {
    const next = run.getBoundingClientRect().width;

    if (width > 0) offset *= next / width;
    width = next;
  });

  const seen = new IntersectionObserver((entries) => {
    rest();

    if (entries.at(-1)?.isIntersecting === true) frame = requestAnimationFrame(step);
  });

  const grab = (event: PointerEvent) => {
    if (event.button !== 0) return;
    drag = { pointerId: event.pointerId, x: event.clientX, at: event.timeStamp, moved: 0 };
    velocity = 0;
  };

  const pull = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return;
    const moved = event.clientX - drag.x;
    const seconds = Math.max(1, event.timeStamp - drag.at) / 1000;
    drag.moved += Math.abs(moved);

    if (drag.moved > DRAG.SLOP && !strip.hasPointerCapture(event.pointerId)) {
      strip.setPointerCapture(event.pointerId);
      strip.setAttribute(DRAGGING_ATTRIBUTE, "true");
    }

    offset -= moved;
    velocity += (-moved / seconds - velocity) * DRAG.SMOOTHING;
    drag.x = event.clientX;
    drag.at = event.timeStamp;
  };

  const letGo = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return;
    const rested = event.timeStamp - drag.at > DRAG.REST_MS;
    velocity = rested ? 0 : Math.max(-TRAVEL.FLING_MOST, Math.min(TRAVEL.FLING_MOST, velocity));
    drag = undefined;
    strip.removeAttribute(DRAGGING_ATTRIBUTE);
  };

  const enter = (event: PointerEvent) => {
    hovered = event.pointerType !== "touch";
  };

  const leave = (event: PointerEvent) => {
    hovered = false;
    letGo(event);
  };

  sized.observe(run);
  seen.observe(strip);
  strip.addEventListener("pointerenter", enter, { signal });
  strip.addEventListener("pointerleave", leave, { signal });
  strip.addEventListener("pointerdown", grab, { signal });
  strip.addEventListener("pointermove", pull, { signal });
  strip.addEventListener("pointerup", letGo, { signal });
  strip.addEventListener("pointercancel", letGo, { signal });

  return () => {
    listening.abort();
    sized.disconnect();
    seen.disconnect();
    rest();
    strip.removeAttribute(DRAGGING_ATTRIBUTE);
    track.style.transform = "";
  };
}

export function useMarksTravel(): MarksTravel {
  const held = useMotionHeld();
  const strip = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const run = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (held || strip.current === null || track.current === null || run.current === null) {
      return undefined;
    }

    return travelMarks(strip.current, track.current, run.current);
  }, [held]);

  return { strip, track, run };
}
